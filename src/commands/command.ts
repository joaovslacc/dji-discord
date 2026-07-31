import type { ChatInputCommandInteraction } from 'discord.js';
import type { BotContext } from '../discord/context.js';

/**
 * Minimal structural type covering every flavor of discord.js slash command
 * builder (plain, with options, with subcommands). We only ever need
 * `.name` and `.toJSON()` outside of the builder itself, so we avoid
 * fighting the builder's increasingly specific TypeScript return types as
 * `.addSubcommand()` / `.addStringOption()` etc. are chained.
 */
export interface SlashCommandLike {
  readonly name: string;
  toJSON(): unknown;
}

export interface Command {
  data: SlashCommandLike;
  execute(interaction: ChatInputCommandInteraction, ctx: BotContext): Promise<void>;
}
