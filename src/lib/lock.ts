// One job at a time across the Orca windows that show the panel.

/** After this time the job runs without its turn, as every job did before there were locks. */
const WAIT_MS = 5_000

/** Runs `job` while no other window runs one of the same name. */
export async function inTurn<T>(name: string, job: () => Promise<T>): Promise<T> {
  let started = false
  try {
    return (await navigator.locks.request(`idea-pad ${name}`, { signal: AbortSignal.timeout(WAIT_MS) }, () => {
      started = true
      return job()
    })) as T
  } catch (error) {
    // Why not an error: the client has no locks, or another window holds this one for too long.
    if (started) throw error
    return job()
  }
}

/** Runs `job` unless another window runs one of the same name already. */
export async function unlessRunning(name: string, job: () => Promise<void>): Promise<void> {
  await navigator.locks.request(`idea-pad ${name}`, { ifAvailable: true }, (lock) => (lock ? job() : undefined))
}
