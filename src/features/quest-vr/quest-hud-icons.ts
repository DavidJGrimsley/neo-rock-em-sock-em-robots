export type QuestHudIconKey =
  'punchGray' | 'punchGreen' | 'uppercutGray' | 'uppercutRed' | 'shieldGray' | 'shieldPurple';

export const QUEST_HUD_ICON_MODULES: Record<QuestHudIconKey, number> = {
  punchGray: require('../../../assets/arena/ui/quest-icons/punch-gray.png'),
  punchGreen: require('../../../assets/arena/ui/quest-icons/punch-green.png'),
  uppercutGray: require('../../../assets/arena/ui/quest-icons/uppercut-gray.png'),
  uppercutRed: require('../../../assets/arena/ui/quest-icons/uppercut-red.png'),
  shieldGray: require('../../../assets/arena/ui/quest-icons/shield-gray.png'),
  shieldPurple: require('../../../assets/arena/ui/quest-icons/shield-purple.png'),
};
