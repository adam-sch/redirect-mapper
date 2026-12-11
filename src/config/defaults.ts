/** Common click-tracking and campaign parameters, dropped by default. */
export const DEFAULT_TRACKING_PARAMS: readonly string[] = [
  'utm_*',
  'gclid',
  'gbraid',
  'wbraid',
  'dclid',
  'fbclid',
  'msclkid',
  'twclid',
  'ttclid',
  'li_fat_id',
  'mc_cid',
  'mc_eid',
  '_ga',
  '_gl',
  '_hsenc',
  '_hsmi',
  'hsa_*',
  'mkt_tok',
  'yclid',
  'igshid',
  'srsltid',
];

export const DEFAULT_INDEX_FILES: readonly string[] = [
  'index.html',
  'index.htm',
  'index.php',
  'default.aspx',
];

export const DEFAULT_CONFIG_FILE = 'redirect-mapper.config.json';
