# Running Scout's `/scout` command in Discord

This page is for whoever operates it: how the command behaves, how it is configured, and how to set it up again. Scout in Telegram is a separate bot with its own page, [telegram-scout.md](telegram-scout.md).

## How it behaves

- `/scout question:<text>` posts the question and Scout's answer in the channel, with Pokter's pages as link buttons. Everyone in the channel reads it.
- Each question stands alone. Scout reads no other message in the server and keeps no conversation.
- The answer comes from the same code as Scout on the website: Pokter's stored records and guides, never a call to an agent.
- A question holding a seed phrase or a private key is refused in a reply only the asker sees.
- Limits are the website's: twelve questions in fifteen minutes per person, keyed by Discord user id, inside the shared hourly ceiling.
- An answer pings nobody, and a link that is not on pokter.xyz is removed before posting.
- When `DISCORD_GUILD_ID` is set, the command answers in that server only.

Discord sends each command to `https://pokter.xyz/api/discord/interactions`, signed with the application's key. The route replies at once that an answer is coming, then writes the answer into that message. No connection to Discord is held open, so there is no bot process to run.

## Configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `DISCORD_PUBLIC_KEY` | Fly secret | The application's public key, from its General Information page. Without it the route refuses every request |
| `DISCORD_GUILD_ID` | Fly secret | The server's id. Limits the command to Pokter's server |
| `DISCORD_APPLICATION_ID` | Local, when registering | The application's id |
| `DISCORD_BOT_TOKEN` | Local, when registering | The bot's token. Used once to register the command; the running site never needs it |

Keep the bot token in a secret store. Never commit it or paste it into an issue or a chat.

## Setting it up

1. **Create the application.** In the [Discord Developer Portal](https://discord.com/developers/applications), make a new application named Scout. On the Bot page, turn Public Bot off so nobody else can add it.
2. **Set the secrets.** Put the public key and the server's id in Fly as `DISCORD_PUBLIC_KEY` and `DISCORD_GUILD_ID`, and let the release finish.
3. **Point Discord at the route.** On General Information, set Interactions Endpoint URL to `https://pokter.xyz/api/discord/interactions`. Discord checks the route as it saves, so this fails until step 2 is live.
4. **Add it to the server.** On the Installation page, choose Guild Install with the `applications.commands` scope, open the install link and pick the server.
5. **Register the command.** With `DISCORD_APPLICATION_ID` and `DISCORD_GUILD_ID` set locally:

   ```bash
   npm run discord:configure -- --token-stdin
   ```

   Enter the bot token on stdin. `npm run discord:configure -- --status --token-stdin` lists what is registered.
6. **Choose where it answers.** In the server, open Server Settings, Integrations, Scout, and limit `/scout` to the channels it belongs in.
