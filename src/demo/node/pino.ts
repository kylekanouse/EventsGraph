// Stands in for the server's logger: what a developer should see goes to the browser's console, and the rest nowhere.
const quiet = (..._said: unknown[]): void => {}

export default () => ({ debug: quiet, info: quiet, warn: (...said: unknown[]) => console.warn(...said), error: (...said: unknown[]) => console.error(...said) })
