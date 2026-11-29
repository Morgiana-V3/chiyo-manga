export const mainFetch: typeof fetch = async (input, init) => {
  if (process.versions.electron && process.type === 'browser') {
    const electron = await import('electron')
    const net = electron.net ?? electron.default?.net
    return net.fetch(input instanceof URL ? input.href : input, init)
  }
  return globalThis.fetch(input, init)
}
