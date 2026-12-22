import type { BoatConfig } from '../core/types';
import { yacht32 } from './yacht32';
import { yacht52 } from './yacht52';
import { yacht80 } from './yacht80';

export const boats: Record<string, BoatConfig> = { yacht32, yacht52, yacht80 };
export { yacht32, yacht52, yacht80 };
