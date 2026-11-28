import { afterEach, expect } from 'vitest';

import { drivers } from './helpers';

// どのテストでも、LINE の代役が「上限違反」を 1 件も検出していないことを確かめる
afterEach(() => {
  for (const d of drivers.splice(0)) {
    expect(d.world.line.violations).toEqual([]);
  }
});
