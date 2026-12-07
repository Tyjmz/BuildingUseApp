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

export function toggleSeatObservationAt<T extends SeatLike>(
  seats: T[],
  index: number
): T[] {
  const selectedSeat = seats[index];
  if (!selectedSeat) return seats;

  if (getSeatObservation(selectedSeat) === 'occupied') {
    return seats.map((seat, seatIndex) =>
      seatIndex === index ? setSeatObservation(seat, 'unoccupied') : seat
    );
  }

  return seats.map((seat, seatIndex) =>
    seatIndex <= index ? setSeatObservation(seat, 'occupied') : seat
  );
}

export function adjustSurveyItemOccupancy<T extends SeatLike>(
  seats: T[],
  extraOccupants: number,
  direction: -1 | 1,
  capacity = seats.length,
  createSeat?: () => T,
): { seats: T[]; extraOccupants: number } {
  const currentExtraOccupants = Math.max(0, Math.floor(extraOccupants));
  const baselineCapacity = Math.max(0, Math.floor(capacity));

  if (direction === 1) {
    const availableIndex = seats.findIndex(
      seat => getSeatObservation(seat) !== 'occupied'
    );
    if (availableIndex === -1 && createSeat) {
      return {
        seats: [...seats, setSeatObservation(createSeat(), 'occupied')],
        extraOccupants: currentExtraOccupants
      };
    }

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

  const updatedSeats = seats.map((seat, index) =>
    index === occupiedIndex ? setSeatObservation(seat, 'unoccupied') : seat
  );
  if (createSeat) {
    while (
      updatedSeats.length > baselineCapacity &&
      getSeatObservation(updatedSeats[updatedSeats.length - 1]) !== 'occupied'
    ) {
      updatedSeats.pop();
    }
  }

  return {
    seats: updatedSeats,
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

export function isOverCapacity(occupantCount: number, capacity: number): boolean {
  return occupantCount > capacity;
}
