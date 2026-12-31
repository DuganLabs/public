import { expect, it } from 'vitest';
import { createSqliteD1 } from '@greenput/shared/testing';
import type { D1Like } from './store';
import { canonicalJoin } from './canonical';
it('preserves the seed pointer before migration and does not resurrect a withdrawn service', async () => {
  const fixture = createSqliteD1({
    sql: [
      "CREATE TABLE f(id,current_version_id); INSERT INTO f VALUES(1,'v1'); CREATE TABLE v(id); INSERT INTO v VALUES('v1')",
    ],
  });
  try {
    const visible = async () =>
      fixture.raw
        .prepare(
          'SELECT 1 FROM f JOIN v ON ' +
            (await canonicalJoin(fixture.db as unknown as D1Like)),
        )
        .all();
    expect(await visible()).toHaveLength(1);
    fixture.raw.exec(
      "CREATE TABLE vertical_service_releases(fsm_id,sequence,fsm_version_id); INSERT INTO vertical_service_releases VALUES (1,1,'v1'),(1,2,NULL)",
    );
    expect(await visible()).toHaveLength(0);
  } finally {
    fixture.close();
  }
});
