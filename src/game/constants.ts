export const TICK_RATE = 128;
export const TICK_DT = 1 / TICK_RATE;
export const MAX_FRAME_DT = 0.1;
export const MAX_TICKS_PER_FRAME = 8;

export const GRAVITY = 800;
export const JUMP_VELOCITY = 301.993377;
export const MAX_SPEED_RIFLE = 215;
export const MAX_SPEED_PISTOL = 240;
export const MAX_SPEED_KNIFE = 250;
export const ACCELERATE = 7.4;
export const AIR_ACCELERATE = 14;
export const AIR_SPEED_CAP = 30;
export const FRICTION = 6.8;
export const STOP_SPEED = 100;
export const WALK_FACTOR = 0.52;
export const CROUCH_FACTOR = 0.34;
export const ADS_FACTOR = 0.74;

// Slide-hopping. Crouching at a run starts a slide; a crouch pressed in the last
// moments before landing also adds speed, up to a multiple of the gun's top speed.
export const SLIDE_START = 0.72;
export const SLIDE_END = 0.42;
export const SLIDE_TIME = 0.75;
export const SLIDE_COOLDOWN = 0.55;
export const SLIDE_FRICTION = 0.95;
export const SLIDE_BOOST = 1.3;
export const SLIDE_FRESH = 0.3;
export const SLIDE_CAP = 1.75;
export const SLIDE_EYE = 37;
export const HOP_CAP = 2;

export const PLAYER_RADIUS = 16;
export const STAND_HEIGHT = 72;
export const CROUCH_HEIGHT = 54;
export const STAND_EYE = 64;
export const CROUCH_EYE = 46;
export const STEP_HEIGHT = 18;
export const SKIN = 0.03125;
export const GROUND_SNAP = 2.0;

export const MOUSE_YAW = 0.022;
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const MAX_HEALTH = 100;
export const MAX_ARMOR = 100;
export const HEAD_MULT = 4;
export const CHEST_MULT = 1;
export const LIMB_MULT = 0.75;

export const MAP_HALF = 640;
export const MAP_WALL = 24;
export const MAX_ACTIVE_HOSTILES = 10;
export const RESPAWN_TIME = 1.5;
export const BOT_RESPAWN_TIME = 2.5;
export const MATCH_TIME = 90;
export const SCORE_TO_WIN = 5;
export const BUY_TIME = 6;
export const COUNTDOWN_TIME = 3;
export const ARMORY_WINDOW = 8;
export const ROUND_TIME = 90;
export const ROUND_END_TIME = 8;
export const WIPE_BEAT = 1.5;
export const ROUNDS_TO_WIN = 5;
export const START_CASH = 600;
export const KILL_REWARD = 200;
export const HEADSHOT_BONUS = 75;
export const ARMOR_PRICE = 850;
export const MEDKIT_PRICE = 400;
export const SLEIGHT_PRICE = 1500;
export const HOLLOW_PRICE = 2500;
export const WAVE_HEAL = 35;
export const KILL_HEAL = 20;
export const WIN_BONUS = 1800;
export const LOSS_BONUS_BASE = 1100;
export const LOSS_BONUS_STEP = 300;
export const LOSS_BONUS_CAP = 2000;
export const LOBBY_COUNTDOWN = 30;
export const LOBBY_MIN_PLAYERS = 2;
export const SPAWN_PROTECT = 0;
export const BUY_ZONE_Z = 400;
export const START_HEALTH = 100;
export const START_MULT = 1;
export const MULT_STEP = 0.5;
