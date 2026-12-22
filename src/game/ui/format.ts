const quantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** Credits buy equipment for this run. Points count toward the leaderboard. */
export const credits = (value: number): string => `${quantity.format(value)} CR`;
export const points = (value: number): string => `${quantity.format(value)} PTS`;
