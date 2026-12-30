import { createTaskQueue } from "@/utils/taskQueue";

const tick = () => new Promise((resolve) => setImmediate(resolve));

it("runs one task at a time, in the order they were added", async () => {
  const enqueue = createTaskQueue();
  const events: string[] = [];
  const task = (name: string) => async () => {
    events.push(`${name} starts`);
    await tick();
    events.push(`${name} ends`);
    return name;
  };

  const results = await Promise.all([enqueue(task("a")), enqueue(task("b"))]);

  expect(results).toEqual(["a", "b"]);
  expect(events).toEqual(["a starts", "a ends", "b starts", "b ends"]);
});

it("reports a failure to its own caller and still runs the next task", async () => {
  const enqueue = createTaskQueue();

  const failed = enqueue(async () => {
    throw new Error("first");
  });
  const next = enqueue(async () => "second");

  await expect(failed).rejects.toThrow("first");
  await expect(next).resolves.toBe("second");
});
