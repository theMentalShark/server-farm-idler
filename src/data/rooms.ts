/** Rooms hold one machine for now (several arrive with racks). Capacity is in the same units as case size. */
export interface RoomDef {
  id: string;
  name: string;
  capacity: number;
  /** Money per game month at generation 0; scaled with the machine's generation like all money. */
  rent: number;
  year: number;
  blurb: string;
}

export const ROOMS: RoomDef[] = [
  { id: 'closet', name: 'Spare closet', capacity: 2, rent: 10, year: 2000, blurb: 'Fits an ITX cube or an ATX tower.' },
  { id: 'room', name: 'Spare room', capacity: 3, rent: 60, year: 2000.5, blurb: 'Fits a 2U server.' },
  { id: 'garage', name: 'Garage', capacity: 8, rent: 300, year: 2003, blurb: 'Fits a rack cabinet.' },
];

export function getRoom(id: string): RoomDef {
  const r = ROOMS.find((x) => x.id === id);
  if (!r) throw new Error(`unknown room ${id}`);
  return r;
}
