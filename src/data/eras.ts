export interface EraDef {
  id: string;
  name: string;
  startYear: number;
  blurb: string;
}

export const ERAS: EraDef[] = [
  { id: 'dotcom', name: 'Dot-com', startYear: 2000, blurb: 'Dial-up is dying. Everyone wants a website.' },
  { id: 'broadband', name: 'Broadband', startYear: 2003, blurb: 'Faster links, fatter pages, bigger backups.' },
  { id: 'cloud', name: 'Cloud', startYear: 2007, blurb: 'Rented servers by the hour. Racks everywhere.' },
  { id: 'gpu', name: 'GPU boom', startYear: 2010, blurb: 'GPUs for rendering, mining and machine learning.' },
];

export function eraAt(year: number): EraDef {
  let cur = ERAS[0];
  for (const e of ERAS) if (year >= e.startYear) cur = e;
  return cur;
}
