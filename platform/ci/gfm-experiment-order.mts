/**
 * The order in which the GF-M experiments run. Each plan registers 120 s for its own command, whatever else the machine does.
 * GF-M02 needs about a minute on a quick machine. On a hosted runner, with three neighbours, it once reached the limit.
 * So it starts first and has one neighbour. The other two workers begin when it is done.
 */
export const SLOWEST_EXPERIMENTS: readonly string[] = ["GF-M02"];

/** Runs `run` once for every id, four at a time, and two at a time while a slow one runs. The first failure rejects. */
export async function eachExperiment(ids: readonly string[], run: (id: string) => Promise<void>, slowest = SLOWEST_EXPERIMENTS) {
  const slow = ids.filter(id => slowest.includes(id));
  const waiting = ids.filter(id => !slowest.includes(id));
  let failed = false;
  const work = async (queue: string[]) => {
    for (let next = queue.shift(); next !== undefined && !failed; next = queue.shift())
      await run(next).catch(error => { failed = true; throw error; });
  };
  const slowDone = work(slow);
  await Promise.all([slowDone.then(() => work(waiting)), work(waiting), slowDone.then(() => work(waiting)), slowDone.then(() => work(waiting))]);
}
