import { scheduleUpload } from '../upload-queue';

it('serializes large and unknown files, releases failures and lets small files through', async () => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => {
    release = resolve;
  });
  const first = scheduleUpload(500 * 1024 * 1024, async large => {
    expect(large).toBe(true);
    await wait;
    throw new Error('interrupted');
  });
  const send = jest.fn(async (large: boolean) => large);
  const next = scheduleUpload(undefined, send);
  expect(await scheduleUpload(10, async large => large)).toBe(false);
  expect(send).not.toHaveBeenCalled();
  release();
  await expect(first).rejects.toThrow('interrupted');
  await expect(next).resolves.toBe(true);
});
