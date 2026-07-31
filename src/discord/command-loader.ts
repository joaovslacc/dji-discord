import { Collection } from 'discord.js';
import type { Command } from '../commands/command.js';

import { command as play } from '../commands/music/play.js';
import { command as playNext } from '../commands/music/play-next.js';
import { command as playPosition } from '../commands/music/play-position.js';
import { command as skip } from '../commands/music/skip.js';
import { command as skipTo } from '../commands/music/skip-to.js';
import { command as pause } from '../commands/music/pause.js';
import { command as resume } from '../commands/music/resume.js';
import { command as stop } from '../commands/music/stop.js';
import { command as disconnect } from '../commands/music/disconnect.js';
import { command as nowPlaying } from '../commands/music/now-playing.js';
import { command as queue } from '../commands/music/queue.js';
import { command as remove } from '../commands/music/remove.js';
import { command as clear } from '../commands/music/clear.js';
import { command as shuffle } from '../commands/music/shuffle.js';
import { command as move } from '../commands/music/move.js';
import { command as loop } from '../commands/music/loop.js';
import { command as playlist } from '../commands/playlist/playlist.js';

/** Every command the bot registers. Add new commands here (and nowhere else). */
export const allCommands: Command[] = [
  play,
  playNext,
  playPosition,
  skip,
  skipTo,
  pause,
  resume,
  stop,
  disconnect,
  nowPlaying,
  queue,
  remove,
  clear,
  shuffle,
  move,
  loop,
  playlist,
];

export function loadCommands(): Collection<string, Command> {
  const collection = new Collection<string, Command>();
  for (const command of allCommands) {
    collection.set(command.data.name, command);
  }
  return collection;
}
