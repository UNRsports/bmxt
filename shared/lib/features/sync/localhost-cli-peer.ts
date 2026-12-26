/** EN: Device id of the CLI that answered the last localhost door hello. */
let rememberedLocalhostCliDeviceId: string | null = null

export function rememberLocalhostCliDeviceId(deviceId: string): void {
  const trimmed = deviceId.trim()
  if (trimmed.length < 8) {
    return
  }
  rememberedLocalhostCliDeviceId = trimmed
}

export function getRememberedLocalhostCliDeviceId(): string | null {
  return rememberedLocalhostCliDeviceId
}

export function clearRememberedLocalhostCliDeviceId(): void {
  rememberedLocalhostCliDeviceId = null
}
