/** Global tuning constants. Balance lives in data files, never in UI code. */
export const DT = 0.1; // sim step in seconds
export const AMBIENT = 25;
export const THROTTLE_TEMP = 80;
export const SHUTDOWN_TEMP = 90;
export const RESTART_TEMP = 60;
export const MIN_THROTTLE = 0.85; // heat throttle never cuts the clock below 85%
export const TAU = 20; // thermal time constant, seconds
export const CLOCK_MIN = 0.5;
export const CLOCK_MAX = 1.5;
export const CLOCK_POWER_EXP = 2.5;
export const MB_PER_REQ = 0.5;
export const GB_PER_REQ_PER_SEC = 0.02;
export const BASE_BILLING_PER_REQ = 0.1;
export const BASE_DEMAND = 30; // req/s at generation 0 with no marketing
export const MARKETING_STEP = 1.25; // demand multiplier per marketing level
export const START_MONEY = 900;
export const OFFLINE_CAP_SEC = 8 * 3600;
export const OFFLINE_CHUNK = 1;
export const SAVE_VERSION = 5;

// Phase 2: calendar, bills, market
export const START_YEAR = 2000;
export const SECONDS_PER_YEAR = 540; // 9 real minutes per game year, online only
export const SECONDS_PER_MONTH = SECONDS_PER_YEAR / 12;
export const HOURS_PER_SEC = 8760 / SECONDS_PER_YEAR;
export const BASE_POWER_PRICE = 0.11; // $/kWh, drifts between 0.08 and 0.15
export const POWER_BILL_SCALE = 2.5; // electricity is paid for the watts actually drawn, which depend on how busy the CPU is
export const LOAD_FLOOR = 0.18; // share of full CPU and GPU power drawn when idle
export const BW_PER_MBPS_MONTH = 0.5; // charged on the traffic actually sent, not on the size of the uplink
export const DRIFT_INTERVAL = 10; // seconds between market drift steps
export const EVENT_WARNING = 20;
export const EVENT_GAP_MIN = 90;
export const EVENT_GAP_MAX = 240;

// Parts market
export const RESALE_START = 0.7; // fraction of the price paid, straight after buying
export const RESALE_DECAY = 0.08; // lost per game year of age
export const RESALE_FLOOR = 0.25;
export const MIN_CLOCK_FOR_BOOT = 0.5;
