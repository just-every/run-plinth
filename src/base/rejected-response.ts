const maximumRefusedBodyBytes = 64 * 1024
const maximumDrainBytes = 512 * 1024
const maximumDiscardMs = 2000

function limitedResponse(response: Response, message: string, status: number, closeConnection = false): Response {
  const headers = new Headers(response.headers)
  // Keep privacy/security policy, but never issue credentials or a redirect
  // when the upload itself was refused.
  for (const name of ['set-cookie', 'location', 'content-length', 'content-encoding']) headers.delete(name)
  headers.set('content-type', 'text/plain; charset=utf-8')
  // A canceled upload can leave the HTTP/1 connection closing after the reply.
  // Ask the client to open a fresh connection for its next request.
  if (closeConnection) headers.set('connection', 'close')
  void response.body?.cancel().catch(() => {})
  return new Response(message, { status, headers })
}

/**
 * Finish a rejected upload before returning its response. This preserves the
 * intended status through workerd's upload proxy without buffering input.
 * Oversized or stalled uploads receive explicit 413/408 responses instead.
 */
export async function rejectedResponse(request: Request, response: Response): Promise<Response> {
  if (!request.body || request.bodyUsed || request.body.locked) return response
  const reader = request.body.getReader()
  let bytes = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<'timeout'>(resolve => {
    timer = setTimeout(() => resolve('timeout'), maximumDiscardMs)
  })
  try {
    for (;;) {
      const result = await Promise.race([reader.read(), deadline])
      if (result === 'timeout') {
        void reader.cancel('Rejected upload exceeded time limit').catch(() => {})
        return limitedResponse(response, 'Request body timeout', 408, true)
      }
      // Continue discarding a modest oversized upload so the 413 can reach the
      // caller without interrupting its write or poisoning a reused connection.
      if (result.done) return bytes > maximumRefusedBodyBytes ? limitedResponse(response, 'Request body too large', 413) : response
      bytes += result.value.byteLength
      if (bytes > maximumDrainBytes) {
        void reader.cancel('Rejected upload exceeded size limit').catch(() => {})
        return limitedResponse(response, 'Request body too large', 413, true)
      }
    }
  } finally {
    clearTimeout(timer)
  }
}

export function notFoundResponse(request: Request): Promise<Response> {
  return rejectedResponse(request, new Response('404 Not Found', { status: 404 }))
}
