import {
  addCalendarDays,
  formatParisFrenchDate,
  formatParisFrenchShortDate,
} from '../../engine/time/paris';
import { ChevronLeftIcon, ChevronRightIcon, ShareIcon } from './Icons';

interface DateBarProps {
  dateStr: string;
  todayStr: string;
  minDate: string;
  maxDate: string;
  shareCopied: boolean;
  onChangeDate: (nextDate: string) => void;
  onShareLink: () => void;
}

export function DateBar({
  dateStr,
  todayStr,
  minDate,
  maxDate,
  shareCopied,
  onChangeDate,
  onShareLink,
}: DateBarProps) {
  const prevDate = addCalendarDays(dateStr, -1);
  const nextDate = addCalendarDays(dateStr, 1);
  const isToday = dateStr === todayStr;

  const shortLabel = formatParisFrenchShortDate(dateStr);
  const fullLabel = formatParisFrenchDate(dateStr);

  return (
    <div className="date-bar">
      <div className="date-nav">
        <button
          type="button"
          className="icon-btn"
          disabled={dateStr <= minDate}
          onClick={() => onChangeDate(prevDate)}
          aria-label="Jour précédent"
        >
          <ChevronLeftIcon />
        </button>

        <label className="date-picker-trigger" aria-label="Choisir une date">
          <span className="date-label date-label-full">
            {isToday ? `Aujourd’hui · ${shortLabel}` : fullLabel}
          </span>
          <span className="date-label date-label-compact">
            {isToday ? `Auj. · ${shortLabel}` : shortLabel}
          </span>
          <input
            type="date"
            className="date-native-input"
            value={dateStr}
            min={minDate}
            max={maxDate}
            onChange={(e) => {
              if (e.target.value) onChangeDate(e.target.value);
            }}
          />
        </label>

        <button
          type="button"
          className="icon-btn"
          disabled={dateStr >= maxDate}
          onClick={() => onChangeDate(nextDate)}
          aria-label="Jour suivant"
        >
          <ChevronRightIcon />
        </button>
      </div>

      {!isToday && todayStr >= minDate && todayStr <= maxDate && (
        <button
          type="button"
          className="date-action-btn"
          onClick={() => onChangeDate(todayStr)}
          title="Revenir à aujourd'hui"
        >
          <span className="date-action-full">Aujourd’hui</span>
          <span className="date-action-compact">Auj.</span>
        </button>
      )}

      <button
        type="button"
        className="date-action-btn date-share-btn"
        onClick={onShareLink}
        aria-label="Partager le lien de cette journée"
        title="Partager ce jour"
      >
        <ShareIcon />
        <span className="date-share-text">{shareCopied ? 'Copié' : 'Lien'}</span>
      </button>
    </div>
  );
}
