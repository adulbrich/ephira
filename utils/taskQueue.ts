/**
 * A queue that runs its tasks one at a time, in the order they were added.
 *
 * For work that reads, awaits, then writes from what it read: two such runs at
 * once each act on a state the other is changing. A task's failure goes to the
 * caller that added it and does not stop the tasks behind it.
 *
 * A task that awaits another added to the same queue never finishes.
 */
export function createTaskQueue() {
  let last: Promise<unknown> = Promise.resolve();

  return function enqueue<Result>(
    task: () => Promise<Result>,
  ): Promise<Result> {
    const result = last.then(task);
    last = result.catch(() => {});
    return result;
  };
}
