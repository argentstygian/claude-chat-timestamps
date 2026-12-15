import type { EngineInterface, Register } from 'claude-code'

// Every message row in the transcript is drawn with an instance id
// (requestId) and its text. The session's transcript file (JSONL) stores each
// message with its ids (`uuid`, and for an assistant reply `message.id`), its
// text, and the time it was written (`timestamp`). This mod reads that file
// once, then only the bytes added since, and finds each row's time by id,
// then by its text; failing both, the time the row was first drawn.

const CHUNK = 4 * 1024 * 1024
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

const byId = new Map<string, number>()
const byText = new Map<string, number>()
const firstSeen = new Map<string, number>()
let path: string | undefined
let offset = 0
let carry: Uint8Array = new Uint8Array(0)
let refreshing: Promise<void> | undefined

const decoder = new TextDecoder()

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

// Letters and digits only, so markdown and spacing differences between the
// stored text and the drawn text don't matter.
function textKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 120)
}

function indexText(text: unknown, ms: number): void {
  if (typeof text !== 'string') return
  const key = textKey(text)
  if (key.length >= 4 && !byText.has(key)) byText.set(key, ms)
}

function indexLine(line: string): void {
  if (!line.includes('"timestamp"')) return
  let row: any
  try {
    row = JSON.parse(line)
  } catch {
    return
  }
  const ms = Date.parse(row?.timestamp)
  if (Number.isNaN(ms)) return
  if (typeof row.uuid === 'string') byId.set(row.uuid, ms)
  const apiId = row?.message?.id
  if (typeof apiId === 'string' && !byId.has(apiId)) byId.set(apiId, ms)

  if (row.type !== 'user' && row.type !== 'assistant') return
  const content = row?.message?.content
  if (typeof content === 'string') {
    indexText(content, ms)
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (block?.type === 'text') indexText(block.text, ms)
    }
  }
}

async function readNew($: EngineInterface): Promise<void> {
  if (path === undefined) {
    path = (await $.session.info()).transcriptPath || ''
  }
  if (path === '') return

  const { size } = await $.fs.stat(path)
  if (size < offset) {
    // The file was replaced or rewritten: start over.
    offset = 0
    carry = new Uint8Array(0)
  }
  while (offset < size) {
    const length = Math.min(CHUNK, size - offset)
    const { base64 } = (await $.fs.read(path, { as: 'bytes', offset, length })) as { base64: string }
    const bytes = concat(carry, fromBase64(base64))
    offset += length

    const lastNewline = bytes.lastIndexOf(10)
    if (lastNewline === -1) {
      carry = bytes
      continue
    }
    carry = bytes.slice(lastNewline + 1)
    const text = decoder.decode(bytes.subarray(0, lastNewline))
    for (const line of text.split('\n')) indexLine(line)
  }
}

function refresh($: EngineInterface): Promise<void> {
  refreshing ??= readNew($)
    .catch(() => {})
    .finally(() => {
      refreshing = undefined
    })
  return refreshing
}

function find(id: string, text: string): { ms: number; how: string } | undefined {
  const direct = byId.get(id)
  if (direct !== undefined) return { ms: direct, how: 'id' }
  for (const part of id.match(UUID) ?? []) {
    const ms = byId.get(part.toLowerCase())
    if (ms !== undefined) return { ms, how: 'uuid-in-id' }
  }
  const key = textKey(text)
  if (key.length >= 4) {
    const ms = byText.get(key)
    if (ms !== undefined) return { ms, how: 'text' }
  }
  // Assistant rows are drawn as `<message.id>-t<block>`: the reply's time.
  const block = /^(msg_\w+)-t\d+$/.exec(id)
  if (block?.[1] !== undefined) {
    const ms = byId.get(block[1])
    if (ms !== undefined) return { ms, how: 'reply-id' }
  }
  return undefined
}

async function timeOf($: EngineInterface, id: string, text: string): Promise<number> {
  let found = find(id, text)
  if (found === undefined) {
    await refresh($)
    found = find(id, text)
  }
  let ms = found?.ms
  if (ms === undefined) {
    // Not on disk yet (a row still streaming): use when it was first drawn.
    ms = firstSeen.get(id)
    if (ms === undefined) {
      ms = await $.clock.now()
      firstSeen.set(id, ms)
    }
  }
  return ms
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
})
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
})

function stamp(ms: number): string {
  const d = new Date(ms)
  return `${dateFormat.format(d)} · ${timeFormat.format(d)}`
}

export const register: Register = on => {
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const ms = await timeOf($, e.requestId, e.props.text)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {await next(e)}
        <Box justifyContent="flex-end" paddingRight={1}>
          <Text dimColor size="caption">{stamp(ms)}</Text>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const ms = await timeOf($, e.requestId, e.props.text)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {await next(e)}
        <Box justifyContent="flex-end" paddingRight={1}>
          <Text dimColor size="caption">Claude · {stamp(ms)}</Text>
        </Box>
      </Box>
    )
  })
}
