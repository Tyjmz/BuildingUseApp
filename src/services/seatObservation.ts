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

export function toggleSeatObservation<T extends SeatLike>(seat: T): T {
  return setSeatObservation(
    seat,
    getSeatObservation(seat) === 'occupied' ? 'unoccupied' : 'occupied'
  );
}

export function toggleSeatObservationRange<T extends SeatLike>(
  seats: T[],
  throughIndex: number
): T[] {
  const observation =
    getSeatObservation(seats[throughIndex]) === 'occupied' ? 'unoccupied' : 'occupied';

  return seats.map((seat, index) =>
    index <= throughIndex ? setSeatObservation(seat, observation) : seat
  );
}

export function adjustSurveyItemOccupancy<T extends SeatLike>(
  seats: T[],
  extraOccupants: number,
  direction: -1 | 1,
): { seats: T[]; extraOccupants: number } {
  const currentExtraOccupants = Math.max(0, Math.floor(extraOccupants));

  if (direction === 1) {
    const availableIndex = seats.findIndex(
      seat => getSeatObservation(seat) !== 'occupied'
    );
    if (availableIndex === -1) {
      return { seats, extraOccupants: currentExtraOccupants + 1 };
    }

    return {
      seats: seats.map((seat, index) =>
        index === availableIndex ? setSeatObservation(seat, 'occupied') : seat
      ),
      extraOccupants: currentExtraOccupants
    };
  }

  if (currentExtraOccupants > 0) {
    return { seats, extraOccupants: currentExtraOccupants - 1 };
  }

  let occupiedIndex = -1;
  for (let index = seats.length - 1; index >= 0; index -= 1) {
    if (getSeatObservation(seats[index]) === 'occupied') {
      occupiedIndex = index;
      break;
    }
  }
  if (occupiedIndex === -1) {
    return { seats, extraOccupants: currentExtraOccupants };
  }

  return {
    seats: seats.map((seat, index) =>
      index === occupiedIndex ? setSeatObservation(seat, 'unoccupied') : seat
    ),
    extraOccupants: currentExtraOccupants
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
