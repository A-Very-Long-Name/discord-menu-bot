import {optionsOf} from './setup.mjs';

export const VOTE_ACCESS_SCHEMA = `CREATE TABLE IF NOT EXISTS vote_blocks (
 guild_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 PRIMARY KEY(guild_id, user_id)
);`;

export const voteAccessCommand = {
 name: 'voteaccess',
 description: 'Block or restore one member’s menu voting in this server',
 type: 1,
 default_member_permissions: '32',
 integration_types: [0],
 contexts: [0],
 options: [
  {type: 6, name: 'user', description: 'Member whose voting access to change', required: true},
  {type: 3, name: 'action', description: 'Block or restore voting', required: true, choices: [
   {name: 'Block', value: 'block'},
   {name: 'Restore', value: 'restore'},
  ]},
 ],
};

export async function changeVoteAccess(env, interaction) {
 const {guild_id: guildId, member, authorizing_integration_owners: owners} = interaction;
 if (!guildId || owners?.['0'] !== guildId) return 'Use this command in a server where the bot is installed.';
 if (!member?.user?.id || !(BigInt(member.permissions || '0') & (8n | 32n))) {
  return 'Manage Server permission is required to change voting access.';
 }
 const {user, action} = optionsOf(interaction);
 if (typeof user !== 'string' || !/^\d{17,20}$/.test(user) || !['block', 'restore'].includes(action)) {
  return 'Choose a user and a valid action.';
 }
 if (action === 'block') {
  await env.DB.prepare('INSERT INTO vote_blocks (guild_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING')
   .bind(guildId, user).run();
  return `Menu voting blocked for <@${user}> in this server.`;
 }
 await env.DB.prepare('DELETE FROM vote_blocks WHERE guild_id=? AND user_id=?').bind(guildId, user).run();
 return `Menu voting restored for <@${user}> in this server.`;
}
