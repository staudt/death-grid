import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { renderShot, shots } from './scenes';

// Compare raw pixels so PNG encoder changes do not invalidate the references.
for (const shot of shots) {
  it(shot[5], () => {
    const { view } = renderShot(shot);
    expect(createHash('sha256').update(view.buf).digest('hex')).toMatchSnapshot();
  });
}
