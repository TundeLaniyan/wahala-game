#!/usr/bin/env node
/**
 * Manage the people who may sign in to the Control Centre over HTTPS (docs/ops/HOSTED_ADMIN_ACCESS.md). Normally run through
 *   ops/hosted/wahala-hosted.sh admin-web add|list|reset|remove ...
 *
 *   admin-users.mjs --state DIR add NAME [--role owner|viewer]   a new user: prints the generated password and the authenticator key ONCE
 *   admin-users.mjs --state DIR reset NAME                       new password + new authenticator key (old sessions end at their next request)
 *   admin-users.mjs --state DIR remove NAME
 *   admin-users.mjs --state DIR list
 * Nothing here lets a person choose a password: a chosen password is how weak ones get in.
 */
import { join, resolve } from 'node:path';
import { AdminStore, ROLES } from './admin-auth.mjs';

const a = process.argv.slice(2);
const opt = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
const state = resolve(opt('--state', 'ops/hosted/state'));
const [cmd, name] = a.filter((x, i) => !x.startsWith('--') && !(a[i - 1] ?? '').startsWith('--'));
const store = new AdminStore(join(state, 'secrets/admins.json'));

const show = (c, verb) => {
  const groups = c.totpSecret.match(/.{1,4}/g).join(' ');
  console.log(`${verb} ${c.name}  (role: ${c.role})`);
  console.log('');
  console.log(
    '  This is shown ONCE. Save both in your password manager now; nothing on the server can show them again.',
  );
  console.log('');
  console.log(`  Password           ${c.password}`);
  console.log(`  Authenticator key  ${groups}`);
  console.log('');
  console.log(
    '  Add the key to an authenticator app (1Password, Google Authenticator, Authy, Apple Passwords...): "enter a setup key",',
  );
  console.log('  time-based, 6 digits. Or open this link on the phone that has the app:');
  console.log(`  ${c.otpauth}`);
};

try {
  if (cmd === 'add') show(store.add(name ?? '', opt('--role', 'owner')), 'created');
  else if (cmd === 'reset') show(store.add(name ?? '', 'owner', { reset: true }), 'new credentials for');
  else if (cmd === 'remove') {
    store.remove(name ?? '');
    console.log(`removed ${name}. Their open sessions end at their next request.`);
  } else if (cmd === 'list') {
    const rows = store.list();
    if (!rows.length)
      console.log('no web administrators yet:  ops/hosted/wahala-hosted.sh admin-web add NAME');
    for (const r of rows) console.log(`${r.name.padEnd(24)} ${r.role.padEnd(7)} created ${r.createdAt}`);
  } else {
    console.error(
      `usage: admin-users.mjs --state DIR add NAME [--role ${ROLES.join('|')}] | reset NAME | remove NAME | list`,
    );
    process.exit(2);
  }
} catch (e) {
  console.error(`admin-users: ${e.message}`);
  process.exit(1);
}
