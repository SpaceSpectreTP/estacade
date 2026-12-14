import type { RouteConfig, ScheduledDeparture } from '../engine/types';

const SPRING_ROSCOFF: ScheduledDeparture[] = [
  { time: '08:30' },
  { time: '10:00' },
  { time: '11:00' },
  { time: '12:00' },
  { time: '14:00' },
  { time: '15:00' },
  { time: '16:00' },
  { time: '17:00' },
  { time: '18:00' },
  { time: '19:00' },
];

const SPRING_BATZ: ScheduledDeparture[] = [
  { time: '07:45' },
  { time: '09:00' },
  { time: '10:30' },
  { time: '11:30' },
  { time: '13:30' },
  { time: '14:30' },
  { time: '15:30' },
  { time: '16:30' },
  { time: '17:30' },
  { time: '18:30' },
];

// Official 2026 brochure autumn timetable (1er septembre -> 14 octobre)
const AUTUMN_ROSCOFF: ScheduledDeparture[] = [
  { time: '08:30' },
  { time: '10:00' },
  { time: '11:00' },
  { time: '11:45' },
  { time: '13:30' },
  { time: '14:30' },
  { time: '15:30' },
  { time: '16:30' },
  { time: '17:20' },
  { time: '18:00' },
  { time: '19:00' },
];

const AUTUMN_BATZ: ScheduledDeparture[] = [
  { time: '07:45' },
  { time: '09:00' },
  { time: '10:30' },
  { time: '11:20' },
  { time: '13:00' },
  { time: '14:00' },
  { time: '15:00' },
  { time: '16:00' },
  { time: '17:00' },
  { time: '17:45' },
  { time: '18:30' },
];

const SUMMER_ROSCOFF: ScheduledDeparture[] = [
  { time: '08:00' },
  { time: '08:30' },
  { time: '09:00' },
  { time: '09:30' },
  { time: '10:00' },
  { time: '10:30' },
  { time: '11:00' },
  { time: '11:30' },
  { time: '12:00' },
  { time: '12:30' },
  { time: '13:00' },
  { time: '13:30' },
  { time: '14:00' },
  { time: '14:30' },
  { time: '15:00' },
  { time: '15:30' },
  { time: '16:00' },
  { time: '16:30' },
  { time: '17:00' },
  { time: '17:30' },
  { time: '18:00' },
  { time: '18:30' },
  { time: '19:00' },
  { time: '19:30' },
  { time: '19:45' },
];

const SUMMER_BATZ: ScheduledDeparture[] = [
  { time: '07:30' },
  { time: '08:00' },
  { time: '08:30' },
  { time: '09:00' },
  { time: '09:30' },
  { time: '10:00' },
  { time: '10:30' },
  { time: '11:00' },
  { time: '11:30' },
  { time: '12:00' },
  { time: '12:30' },
  { time: '13:00' },
  { time: '13:30' },
  { time: '14:00' },
  { time: '14:30' },
  { time: '15:00' },
  { time: '15:30' },
  { time: '16:00' },
  { time: '16:30' },
  { time: '17:00' },
  { time: '17:30' },
  { time: '18:00' },
  { time: '18:30' },
  { time: '19:00' },
  { time: '19:30' },
];

const WINTER_ROSCOFF: ScheduledDeparture[] = [
  { time: '08:30', cancelledOnSundayOrHoliday: true },
  { time: '10:00' },
  { time: '11:30' },
  { time: '13:30' },
  { time: '15:30' },
  { time: '16:30' },
  { time: '17:30' },
  { time: '18:30' },
];

const WINTER_BATZ: ScheduledDeparture[] = [
  { time: '07:45', cancelledOnSundayOrHoliday: true },
  { time: '09:00' },
  { time: '10:30' },
  { time: '13:00' },
  { time: '14:00' },
  { time: '16:00' },
  { time: '17:00' },
  { time: '18:00' },
];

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
  // Verified OpenStreetMap coordinates (Quai Neuf, Estacade N460140527, foot of piers N5140819349)
  mapsUrl: {
    vieuxPort: 'https://www.google.com/maps/search/?api=1&query=48.72640,-3.97945',
    estacade: 'https://www.google.com/maps/search/?api=1&query=48.73193,-3.98252',
    junction: 'https://www.google.com/maps/search/?api=1&query=48.72678,-3.98124',
  },
  liveSources: {
    shomStationId: 54,
    latitude: 48.728,
    longitude: -3.982,
    // The 2 vessels of the 7-boat fleet confirmed emitting live AIS (ANFR Dec 2026 + VesselFinder)
    aisVessels: [
      {
        name: "L'Hermine",
        mmsi: '227009880',
        url: 'https://www.vesselfinder.com/vessels/details/227009880',
      },
      {
        name: 'Enez Vaz',
        mmsi: '227004110',
        url: 'https://www.vesselfinder.com/vessels/details/227004110',
      },
    ],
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
  // Calibrated on Région Bretagne AFGC (+5m CM) + 799 official Vedettes sailings
  // (pure astro replay: 681/681 decided = 100%, 118 abstentions, 0 false VP / 0 false Estacade)
  // + 5 years (43,426 obs) of SHOM REFMAR Station 54 Roscoff surge persistence.
  rule: {
    kind: 'height-probit',
    thresholdMeters: 5.2,
    sigmaOperationalMeters: 0.24,
    sigmaAstroMeters: 0.147,
    sigmaSensorMeters: 0.015,
    surgeDecayHours: 15,
    sigmaGrowthHours: 9,
    vieuxPortMinProb: 0.95,
    estacadeMaxProb: 0.1,
    turnaroundPairMaxGapMin: 50,
  },
  // Official OT Roscoff / Vedettes threshold for modified or cancelled low-tide sailings
  springTideWarningCoeff: 100,
  periods: [
    {
      id: 'hiver-2026-2027',
      label: 'Horaires d’hiver',
      shortLabel: 'Hiver',
      startDate: '2026-10-15',
      endDate: '2027-03-31',
      sundayHolidayNote:
        'Les départs de 07h45 (Île de Batz) et 08h30 (Roscoff) sont annulés les dimanches et jours fériés.',
      departures: {
        'roscoff-to-batz': WINTER_ROSCOFF,
        'batz-to-roscoff': WINTER_BATZ,
      },
    },
    {
      id: 'printemps-2027-ref',
      label: 'Printemps (réf. 2026)',
      shortLabel: 'Printemps',
      startDate: '2027-04-01',
      endDate: '2027-07-04',
      isReferenceSchedule: true,
      referenceNote:
        'Horaires de printemps repris de la grille officielle 2026 : confirmez la grille 2027 auprès de la compagnie avant le départ.',
      sundayHolidayNote: '',
      departures: {
        'roscoff-to-batz': SPRING_ROSCOFF,
        'batz-to-roscoff': SPRING_BATZ,
      },
    },
    {
      id: 'ete-2027-ref',
      label: 'Été (réf. 2026)',
      shortLabel: 'Été (réf.)',
      startDate: '2027-07-05',
      endDate: '2027-08-31',
      isReferenceSchedule: true,
      referenceNote:
        'Horaires d’été repris de la grille officielle 2026 : confirmez les dates exactes d’été 2027 auprès de la compagnie.',
      sundayHolidayNote: '',
      departures: {
        'roscoff-to-batz': SUMMER_ROSCOFF,
        'batz-to-roscoff': SUMMER_BATZ,
      },
    },
    {
      id: 'automne-2027-ref',
      label: 'Automne (réf. 2026)',
      shortLabel: 'Automne',
      startDate: '2027-09-01',
      endDate: '2027-10-14',
      isReferenceSchedule: true,
      referenceNote:
        'Horaires d’automne repris du dépliant officiel 2026 : confirmez la grille 2027 auprès de la compagnie.',
      sundayHolidayNote: '',
      departures: {
        'roscoff-to-batz': AUTUMN_ROSCOFF,
        'batz-to-roscoff': AUTUMN_BATZ,
      },
    },
    {
      id: 'hiver-2027-ref',
      label: 'Hiver (réf. 2026)',
      shortLabel: 'Hiver (réf.)',
      startDate: '2027-10-15',
      endDate: '2027-12-31',
      isReferenceSchedule: true,
      referenceNote:
        'Horaires d’hiver repris de la grille officielle 2026–2027 : confirmez la nouvelle grille auprès de la compagnie.',
      sundayHolidayNote:
        'Les départs de 07h45 (Île de Batz) et 08h30 (Roscoff) sont annulés les dimanches et jours fériés.',
      departures: {
        'roscoff-to-batz': WINTER_ROSCOFF,
        'batz-to-roscoff': WINTER_BATZ,
      },
    },
  ],
  exceptions: [],
};
