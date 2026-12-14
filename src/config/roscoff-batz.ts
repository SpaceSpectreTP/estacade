import type { RouteConfig } from '../engine/types';

export const ROSCOFF_BATZ_CONFIG: RouteConfig = {
  id: 'roscoff-batz',
  name: 'Roscoff ↔ Île de Batz',
  operator: {
    name: "Vedettes de l'Île de Batz",
    officialScheduleUrl:
      'https://www.vedettes-ile-de-batz.com/horaires-traversees-roscoff-ile-de-batz/tarifs-navette-ile-bretagne-nord/',
    bookingUrl: 'https://www.vedettes-ile-de-batz.com/',
    phone: '07 62 61 12 12',
  },
  mapsUrl: {
    vieuxPort: 'https://www.google.com/maps/search/?api=1&query=48.7277,-3.9817',
    estacade: 'https://www.google.com/maps/search/?api=1&query=48.7320,-3.9815',
  },
  timezone: 'Europe/Paris',
  crossingMin: 15,
  boardMarginMin: 5,
  quays: {
    vieuxPort: {
      id: 'vieux-port',
      name: 'Vieux Port (Quai Neuf)',
      shortName: 'Vieux Port',
      subtitle: 'Accès direct au pied du Vieux Port',
      extraWalkMin: 0,
      distanceMeters: 0,
    },
    estacade: {
      id: 'estacade',
      name: "Bout de l'estacade",
      shortName: 'Estacade',
      subtitle: '590 m de passerelle exposée depuis le Vieux Port',
      extraWalkMin: 10,
      distanceMeters: 590,
    },
  },
  rule: {
    kind: 'hw-window',
    beforeMin: 180,
    afterMin: 180,
    uncertaintyMin: 20,
  },
  springTideWarningCoeff: 95,
  periods: [
    {
      id: 'hiver-2026-2027',
      label: 'Grille d’hiver',
      startDate: '2026-10-15',
      endDate: '2027-03-31',
      sundayHolidayNote:
        'Les départs de 07h45 (Île de Batz) et 08h30 (Roscoff) sont annulés les dimanches et jours fériés.',
      departures: {
        'roscoff-to-batz': [
          { time: '08:30', cancelledOnSundayOrHoliday: true },
          { time: '10:00' },
          { time: '11:30' },
          { time: '13:30' },
          { time: '15:30' },
          { time: '16:30' },
          { time: '17:30' },
          { time: '18:30' },
        ],
        'batz-to-roscoff': [
          { time: '07:45', cancelledOnSundayOrHoliday: true },
          { time: '09:00' },
          { time: '10:30' },
          { time: '13:00' },
          { time: '14:00' },
          { time: '16:00' },
          { time: '17:00' },
          { time: '18:00' },
        ],
      },
    },
  ],
  exceptions: [],
};
