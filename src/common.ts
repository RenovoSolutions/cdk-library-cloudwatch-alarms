import {
  aws_cloudwatch as cloudwatch,
  Duration,
  Token,
} from 'aws-cdk-lib';

/**
 * The base properties for an alarm where default values
 * are consistent across all alarms.
 */
export interface AlarmBaseProps {
  /**
   * The action to take when an alarm is triggered.
   *
   * @default - None
   */
  readonly alarmAction?: cloudwatch.IAlarmAction;
  /**
   * The action to take when an alarm enters the ok state.
   *
   * @default - None
   */
  readonly okAction?: cloudwatch.IAlarmAction;
  /**
   * The action to take when an alarm has insufficient data.
   *
   * @default - None
   */
  readonly insufficientDataAction?: cloudwatch.IAlarmAction;
  /**
   * How to handle missing data for this alarm.
   *
   * @default TreatMissingData.MISSING
   */
  readonly treatMissingData?: cloudwatch.TreatMissingData;
}

/**
 * The comparison operators accepted by CloudWatch anomaly detection alarms.
 *
 * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Alarm-on-Anomaly-Detection.html
 */
export type AnomalyComparisonOperator =
  | cloudwatch.ComparisonOperator.GREATER_THAN_UPPER_THRESHOLD
  | cloudwatch.ComparisonOperator.LESS_THAN_LOWER_THRESHOLD
  | cloudwatch.ComparisonOperator.LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD;

/**
 * Validates concrete evaluation counts and CloudWatch's total evaluation-window limits.
 * Unresolved counts are validated by CloudWatch when deployed.
 *
 * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/APIReference/API_PutMetricAlarm.html
 */
export function validateTotalAlarmPeriod(period: Duration, evaluationPeriods: number, alarmName: string) {
  if (Token.isUnresolved(evaluationPeriods)) return;
  if (!Number.isInteger(evaluationPeriods) || evaluationPeriods < 1) {
    throw new Error(`The evaluationPeriods for ${alarmName} must be a positive integer.`);
  }
  const periodSeconds = period.toSeconds();
  const maximumWindow = periodSeconds < Duration.hours(1).toSeconds() ? Duration.days(1) : Duration.days(7);
  if (periodSeconds * evaluationPeriods > maximumWindow.toSeconds()) {
    throw new Error(`The period (${periodSeconds}) over which the metric for ${alarmName} is measured multiplied by the number of evaluation periods (${evaluationPeriods}) exceeds the maximum evaluation window of ${maximumWindow.toHumanString()}.`);
  }
}

/**
 * Validates an anomaly alarm's period and concrete M-out-of-N counts.
 * Unresolved counts are validated by CloudWatch when deployed.
 *
 * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Create_Anomaly_Detection_Alarm.html
 */
export function validateAnomalyAlarm(period: Duration, evaluationPeriods: number, datapointsToAlarm: number | undefined, alarmName: string) {
  const periodSeconds = period.toSeconds();
  if (periodSeconds < 60 || periodSeconds % 60 !== 0) {
    throw new Error(`The period for ${alarmName} must be a whole number of minutes and at least one minute.`);
  }
  validateTotalAlarmPeriod(period, evaluationPeriods, alarmName);
  if (datapointsToAlarm === undefined || Token.isUnresolved(datapointsToAlarm)) return;
  if (!Number.isInteger(datapointsToAlarm) || datapointsToAlarm < 1) {
    throw new Error(`The datapointsToAlarm for ${alarmName} must be a positive integer.`);
  }
  if (!Token.isUnresolved(evaluationPeriods) && datapointsToAlarm > evaluationPeriods) {
    throw new Error(`The datapointsToAlarm (${datapointsToAlarm}) for ${alarmName} must not exceed evaluationPeriods (${evaluationPeriods}).`);
  }
}
