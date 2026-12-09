import { expect, it } from 'vitest';
import { startTestServer } from './helpers';

it('a server started without a control token has no control listener and no control object', async () => {
  const plain = await startTestServer();
  try {
    expect(plain.control).toBeNull();
  } finally {
    await plain.close();
  }
});
