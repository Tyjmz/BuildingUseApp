import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterSurveys,
  meetsMinimumSurveySessions
} from '../src/services/analyticsService.ts';

function survey(id, floorName, year, month, day, hour, minute) {
  return {
    id,
    floorName,
    createdAt: new Date(year, month - 1, day, hour, minute).toISOString()
  };
}

test('survey filters can select one specific survey', () => {
  const surveys = [
    survey('first', 'Floor 1', 2026, 4, 2, 12, 0),
    survey('second', 'Floor 1', 2026, 4, 3, 12, 0)
  ];

  const filtered = filterSurveys(surveys, {
    floor: null,
    surveyId: 'second',
    fromDate: '',
    toDate: '',
    fromTime: '',
    toTime: ''
  });

  assert.deepEqual(filtered.map(item => item.id), ['second']);
});

test('minimum survey thresholds include exactly matching session counts', () => {
  assert.equal(meetsMinimumSurveySessions(1, 1), true);
  assert.equal(meetsMinimumSurveySessions(1, 2), false);
  assert.equal(meetsMinimumSurveySessions(3, 3), true);
  assert.equal(meetsMinimumSurveySessions(4, 5), false);
  assert.equal(meetsMinimumSurveySessions(5, 5), true);
});

test('survey filters apply local time bounds and retain date and floor filters', () => {
  const surveys = [
    survey('early', 'Floor 1', 2026, 4, 2, 8, 59),
    survey('start', 'Floor 1', 2026, 4, 2, 9, 0),
    survey('middle', 'Floor 1', 2026, 4, 3, 12, 30),
    survey('end', 'Floor 1', 2026, 4, 4, 17, 0),
    survey('late', 'Floor 1', 2026, 4, 4, 17, 1),
    survey('other-floor', 'Floor 2', 2026, 4, 3, 12, 30),
    survey('other-date', 'Floor 1', 2026, 4, 6, 12, 30)
  ];

  const filtered = filterSurveys(surveys, {
    floor: 'Floor 1',
    fromDate: surveys[0].createdAt.slice(0, 10),
    toDate: surveys[4].createdAt.slice(0, 10),
    fromTime: '09:00',
    toTime: '17:00'
  });

  assert.deepEqual(filtered.map(item => item.id), ['start', 'middle', 'end']);
});

test('survey time filters support ranges crossing midnight', () => {
  const surveys = [
    survey('before', 'Floor 1', 2026, 4, 2, 21, 59),
    survey('late', 'Floor 1', 2026, 4, 2, 22, 0),
    survey('after-midnight', 'Floor 1', 2026, 4, 3, 1, 0),
    survey('after-window', 'Floor 1', 2026, 4, 3, 2, 1)
  ];

  const filtered = filterSurveys(surveys, {
    floor: null,
    fromDate: '',
    toDate: '',
    fromTime: '22:00',
    toTime: '02:00'
  });

  assert.deepEqual(filtered.map(item => item.id), ['late', 'after-midnight']);
});

test('floor filters distinguish equal display names across buildings', () => {
  const surveys = [
    { ...survey('library', 'Floor 1', 2026, 4, 2, 12, 0), buildingId: 'building-a', floorStableId: 'floor-a' },
    { ...survey('science', 'Floor 1', 2026, 4, 2, 12, 0), buildingId: 'building-b', floorStableId: 'floor-b' }
  ];

  const filtered = filterSurveys(surveys, {
    floor: 'building-a:floor-a',
    fromDate: '',
    toDate: '',
    fromTime: '',
    toTime: ''
  });

  assert.deepEqual(filtered.map(item => item.id), ['library']);
});
