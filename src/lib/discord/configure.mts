/**
 * Register the /scout command in Pokter's Discord server, or show what is registered.
 *
 * The write replaces every command this application has in that server, so
 * the application should be Scout's alone.
 */
import { SCOUT_COMMAND } from './interactions';

const statusOnly = process.argv.includes('--status');
const fromStdin = process.argv.includes('--token-stdin');
const token = fromStdin
  ? (await new Promise<string>((resolve) => {
      let value = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk: string) => { value += chunk; });
      process.stdin.on('end', () => resolve(value.split('\n')[0].trim()));
    }))
  : process.env.DISCORD_BOT_TOKEN;
const application = process.env.DISCORD_APPLICATION_ID;
const guild = process.env.DISCORD_GUILD_ID;
if (!token) throw new Error('Set DISCORD_BOT_TOKEN or use --token-stdin.');
if (!application || !/^\d{5,25}$/.test(application)) throw new Error('Set DISCORD_APPLICATION_ID to the application’s id.');
if (!guild || !/^\d{5,25}$/.test(guild)) throw new Error('Set DISCORD_GUILD_ID to the server’s id.');

const response = await fetch(`https://discord.com/api/v10/applications/${application}/guilds/${guild}/commands`, {
  method: statusOnly ? 'GET' : 'PUT',
  headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
  ...(statusOnly ? {} : { body: JSON.stringify([SCOUT_COMMAND]) }),
  signal: AbortSignal.timeout(10_000),
});
const result = await response.json() as Array<{ name: string; description: string }> | { message?: string };
if (!response.ok || !Array.isArray(result)) {
  throw new Error(`Discord refused (${response.status}): ${Array.isArray(result) ? '' : result.message ?? 'no reason given'}`);
}
console.log(statusOnly
  ? JSON.stringify(result.map((command) => ({ name: command.name, description: command.description })), null, 2)
  : `Registered ${result.map((command) => `/${command.name}`).join(', ')} in server ${guild}.`);
