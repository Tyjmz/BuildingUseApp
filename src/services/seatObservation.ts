export type SeatObservation = 'not-observed' | 'unoccupied' | 'occupied';

export function isSeatObservation(value: string): value is SeatObservation {
  return value === 'not-observed' || value === 'unoccupied' || value === 'occupied';
}

type SeatLike = {
  occupied: boolean;
  observation?: SeatObservation;
};

export function getSeatObservation(seat: SeatLike): SeatObservation {
  if (seat.observation && isSeatObservation(seat.observation)) return seat.observation;
  return seat.occupied ? 'occupied' : 'unoccupied';
}

export function setSeatObservation<T extends SeatLike>(
  seat: T,
  observation: SeatObservation
): T {
  return {
    ...seat,
    observation,
    occupied: observation === 'occupied'
  };
}

export function countSeatObservations(seats: SeatLike[]) {
  return seats.reduce(
    (counts, seat) => {
      const observation = getSeatObservation(seat);
      if (observation !== 'not-observed') counts.observed += 1;
      if (observation === 'occupied') counts.occupied += 1;
      return counts;
    },
    { occupied: 0, observed: 0 }
  );
}
