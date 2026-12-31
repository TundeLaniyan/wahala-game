/**
 * `career-reset`: look at, or reset, ONE test account's Career progress. A dry run by default: it prints what it would remove and changes
 * nothing. To change data BOTH `--apply` and `--confirm <exact display name>` are required.
 *
 *   node careerReset.mjs --player <display name | player id>                       (dry run: shows the account, changes nothing)
 *   node careerReset.mjs --player <name> --apply --confirm <name>                  (resets that one account)
 *
 * The beta launcher wraps it and takes a database backup first: `npm run beta:tunnel -- career-reset --player NAME [--apply]`.
 */
import { createPlatform } from '../app';
import { openDb } from '../bootstrap';
import { loadConfig, withSecretFiles } from '../config';
import { silentLogger } from '../logger';
import { CAREER_RULES } from '../career/rules';
import { ResetRefused, findPlayer, inspectCareer, resetCareer } from '../career/reset';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const apply = process.argv.includes('--apply');
const ref = arg('--player');
const confirm = arg('--confirm');

if (!ref) {
  console.error(
    'usage: career-reset --player <display name or player id> [--apply --confirm <exact display name>]',
  );
  process.exit(2);
}

const config = loadConfig(withSecretFiles());
const platform = await createPlatform(config, await openDb(config), {
  logger: silentLogger,
  skipMigrations: true,
});
let code = 0;
try {
  const player = await findPlayer(platform.db, ref);
  if (!player) {
    console.error(`No single account matches "${ref}" (use the player id if two accounts share a name).`);
    code = 1;
  } else {
    const info = await inspectCareer(platform.db, CAREER_RULES, player.id);
    console.log(`Account: ${info!.displayName} (${info!.kind}, ${info!.status})  id ${info!.playerId}`);
    console.log(
      `Career:  Level ${info!.level}, ${info!.xpTotal} XP, ${info!.matchesAwarded} paid matches, banners ${info!.unlocks.join(', ') || 'none'}, equipped ${info!.equippedBanner ?? 'none'}`,
    );
    console.log(
      `Records: ${info!.ledgerRows} ledger rows (sum ${info!.ledgerSum}), ${info!.summaries} match summaries; ledger ${info!.consistent ? 'consistent with the profile' : 'NOT consistent with the profile (a reset fixes this)'}`,
    );
    if (!apply) {
      console.log('\nDRY RUN: nothing was changed.');
      console.log(
        `To reset this account's Career to a clean start add:  --apply --confirm "${info!.displayName}"`,
      );
    } else {
      try {
        const r = await resetCareer(platform.db, CAREER_RULES, player.id, confirm ?? '', new Date());
        console.log(
          `\nRESET DONE: Level ${r.before.level} -> ${r.after.level}, ${r.before.xpTotal} -> ${r.after.xpTotal} XP, ${r.before.unlocks.length} banners removed, ${r.before.ledgerRows} ledger rows and ${r.before.summaries} summaries removed. Played matches are kept and cannot be paid again.`,
        );
      } catch (e) {
        if (e instanceof ResetRefused) {
          console.error(`\nREFUSED: ${e.message}. Nothing was changed.`);
          code = 1;
        } else throw e;
      }
    }
  }
} finally {
  await platform.close();
}
process.exit(code);
