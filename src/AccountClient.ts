import type { AuthConfig } from './MarginAuth'

function loadClient(settings: AuthConfig) {
  return import('./MarginAuth').then(({ createMarginAuth, authMessage }) => ({
    ...createMarginAuth(settings), authMessage,
  }))
}

let clientPromise: ReturnType<typeof loadClient> | undefined

export function getAccountClient(settings: AuthConfig) {
  return clientPromise ??= loadClient(settings).catch(error => {
    clientPromise = undefined
    throw error
  })
}
