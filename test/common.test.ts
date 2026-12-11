import { CfnParameter, Duration, Stack } from 'aws-cdk-lib';
import { validateAnomalyAlarm, validateTotalAlarmPeriod } from '../src/common';

test('evaluation-window limits distinguish sub-hourly and hourly periods', () => {
  expect(() => validateTotalAlarmPeriod(Duration.minutes(30), 48, 'Alarm')).not.toThrow();
  expect(() => validateTotalAlarmPeriod(Duration.minutes(30), 49, 'Alarm')).toThrow('maximum evaluation window');
  expect(() => validateTotalAlarmPeriod(Duration.hours(1), 168, 'Alarm')).not.toThrow();
  expect(() => validateTotalAlarmPeriod(Duration.hours(1), 169, 'Alarm')).toThrow('maximum evaluation window');
});

test.each([0, -1, 1.5])('concrete evaluation counts must be positive integers: %s', evaluationPeriods => {
  expect(() => validateTotalAlarmPeriod(Duration.minutes(5), evaluationPeriods, 'Alarm')).toThrow('positive integer');
});

test.each([0, -1, 1.5])('concrete breaching counts must be positive integers: %s', datapointsToAlarm => {
  expect(() => validateAnomalyAlarm(Duration.minutes(5), 3, datapointsToAlarm, 'Alarm')).toThrow('positive integer');
});

test('validation preserves unresolved evaluation and breaching counts', () => {
  const stack = new Stack();
  const count = new CfnParameter(stack, 'Count', { type: 'Number' }).valueAsNumber;
  expect(() => validateAnomalyAlarm(Duration.minutes(5), count, 2, 'EvaluationParameter')).not.toThrow();
  expect(() => validateAnomalyAlarm(Duration.minutes(5), 3, count, 'BreachingParameter')).not.toThrow();
  expect(() => validateAnomalyAlarm(Duration.minutes(5), count, undefined, 'DefaultBreaches')).not.toThrow();
});
