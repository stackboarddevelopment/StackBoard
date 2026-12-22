type ToolPlanTier = 'free' | 'pro';

interface ToolPlanLimits {
  alarms: number;
  clocks: number;
  customSoundMaxDurationSec: number;
  customSoundMaxSizeBytes: number;
  customSounds: number;
  isExpanded: boolean;
  timers: number;
}

const VALID_TOOL_KEYS = [
  'alarm',
  'clock',
  'coin_flip',
  'currency_converter',
  'dice_roller',
  'name_picker',
  'rps',
  'stopwatch',
  'team_generator',
  'timer',
  'unit_converter',
] as const;

type ToolKey = typeof VALID_TOOL_KEYS[number];

const TOOL_LIMITS_BY_PLAN: Record<ToolPlanTier, ToolPlanLimits> = {
  free: {
    alarms: 10,
    clocks: 25,
    customSoundMaxDurationSec: 30,
    customSoundMaxSizeBytes: 2 * 1024 * 1024,
    customSounds: 3,
    isExpanded: false,
    timers: 10,
  },
  pro: {
    alarms: 1000,
    clocks: 1000,
    customSoundMaxDurationSec: 30,
    customSoundMaxSizeBytes: 2 * 1024 * 1024,
    customSounds: 50,
    isExpanded: true,
    timers: 1000,
  },
};

function getToolLimitsForPlan(plan: ToolPlanTier): ToolPlanLimits {
  return TOOL_LIMITS_BY_PLAN[plan] || TOOL_LIMITS_BY_PLAN.free;
}

function isValidToolKey(value: string): value is ToolKey {
  return (VALID_TOOL_KEYS as readonly string[]).includes(value);
}

export {
  getToolLimitsForPlan,
  isValidToolKey,
  TOOL_LIMITS_BY_PLAN,
  VALID_TOOL_KEYS
};

export type {
  ToolKey,
  ToolPlanLimits,
  ToolPlanTier
};
