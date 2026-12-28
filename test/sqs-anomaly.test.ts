import {
  App, Aspects, Duration, Stack,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as actions,
  aws_sns as sns,
  aws_sqs as sqs,
} from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import { matchesAnomalyMetric } from './anomaly-test-helpers';
import * as alarms from '../src/sqs';

const testEnv = { account: '123456789012', region: 'us-west-2' };
const bundleConfig = {
  configApproximateAgeOfOldestMessageAlarm: { threshold: 300 },
  configApproximateNumberOfMessagesNotVisibleAlarm: { threshold: 20 },
  configApproximateNumberOfMessagesVisibleAlarm: { threshold: 50 },
};

function queueStack() {
  const stack = new Stack(new App(), 'TestStack', { env: testEnv });
  const queue = new alarms.Queue(stack, 'Queue');
  return { stack, queue };
}

test('backlog anomaly defaults use Average queue depth and preserve the static depth alarm', () => {
  const { stack, queue } = queueStack();
  queue.alarmApproximateNumberOfMessagesVisibleAnomaly();
  queue.alarmApproximateNumberOfMessagesVisible({ threshold: 50 });
  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    EvaluationPeriods: 4,
    DatapointsToAlarm: 3,
    TreatMissingData: 'missing',
    ComparisonOperator: 'GreaterThanUpperThreshold',
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 2)' }),
      Match.objectLike({
        MetricStat: {
          Metric: {
            Namespace: 'AWS/SQS',
            MetricName: 'ApproximateNumberOfMessagesVisible',
            Dimensions: [{ Name: 'QueueName', Value: stack.resolve(queue.queueName) }],
          },
          Period: 300,
          Stat: 'Average',
        },
      }),
    ]),
  });
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    MetricName: 'ApproximateNumberOfMessagesVisible', Threshold: 50, Period: 60,
  });
});

test('backlog anomaly forwards timing, comparison, band and action overrides', () => {
  const { stack, queue } = queueStack();
  const action = new actions.SnsAction(new sns.Topic(stack, 'Destination'));
  queue.alarmApproximateNumberOfMessagesVisibleAnomaly({
    alarmName: 'CustomBacklog',
    alarmDescription: 'Custom description',
    period: Duration.minutes(10),
    evaluationPeriods: 6,
    datapointsToAlarm: 4,
    stdDevs: 5,
    comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD,
    treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    alarmAction: action,
    okAction: action,
    insufficientDataAction: action,
  });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'CustomBacklog',
    AlarmDescription: 'Custom description',
    EvaluationPeriods: 6,
    DatapointsToAlarm: 4,
    TreatMissingData: 'notBreaching',
    ComparisonOperator: 'LessThanLowerOrGreaterThanUpperThreshold',
    AlarmActions: [Match.anyValue()],
    OKActions: [Match.anyValue()],
    InsufficientDataActions: [Match.anyValue()],
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 5)' }),
      Match.objectLike({ MetricStat: Match.objectLike({ Period: 600 }) }),
    ]),
  });
});

test.each(['bundle', 'aspect'])('backlog anomaly inherits actions and explicit-undefined missing-data settings through the %s', entry => {
  const { stack, queue } = queueStack();
  const action = new actions.SnsAction(new sns.Topic(stack, 'Destination'));
  const settings = {
    ...bundleConfig,
    defaultAlarmAction: action,
    defaultOkAction: action,
    defaultInsufficientDataAction: action,
    treatMissingData: cloudwatch.TreatMissingData.IGNORE,
    configApproximateNumberOfMessagesVisibleAnomalyAlarm: { treatMissingData: undefined },
  };
  if (entry === 'bundle') queue.applyRecommendedAlarms(settings);
  else Aspects.of(stack).add(new alarms.SqsRecommendedAlarmsAspect(settings));
  const template = Template.fromStack(stack);
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    TreatMissingData: 'ignore',
    AlarmActions: [{ Ref: Match.stringLikeRegexp('^Destination') }],
    OKActions: [{ Ref: Match.stringLikeRegexp('^Destination') }],
    InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^Destination') }],
    Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Stat: 'Average' }) })]),
  });
  template.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: 'ApproximateAgeOfOldestMessage', Threshold: 300 });
});

test('backlog anomaly overrides bundle settings and prefixes shared custom names per queue', () => {
  const { stack, queue } = queueStack();
  const other = new alarms.Queue(stack, 'OtherQueue');
  const defaultAction = new actions.SnsAction(new sns.Topic(stack, 'DefaultDestination'));
  const customAction = new actions.SnsAction(new sns.Topic(stack, 'CustomDestination'));
  Aspects.of(stack).add(new alarms.SqsRecommendedAlarmsAspect({
    ...bundleConfig,
    defaultAlarmAction: defaultAction,
    defaultOkAction: defaultAction,
    defaultInsufficientDataAction: defaultAction,
    treatMissingData: cloudwatch.TreatMissingData.MISSING,
    configApproximateNumberOfMessagesVisibleAnomalyAlarm: {
      alarmName: 'SharedBacklog',
      treatMissingData: cloudwatch.TreatMissingData.IGNORE,
      alarmAction: customAction,
      okAction: customAction,
      insufficientDataAction: customAction,
    },
  }));
  const template = Template.fromStack(stack);
  for (const resource of [queue, other]) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: stack.resolve(`${resource.queueName} - SharedBacklog`),
      TreatMissingData: 'ignore',
      AlarmActions: [{ Ref: Match.stringLikeRegexp('^CustomDestination') }],
      OKActions: [{ Ref: Match.stringLikeRegexp('^CustomDestination') }],
      InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^CustomDestination') }],
      Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Stat: 'Average' }) })]),
    });
  }
});

test('backlog anomaly can be excluded while retaining the absolute backlog and message-age alarms', () => {
  const { stack, queue } = queueStack();
  queue.applyRecommendedAlarms({
    ...bundleConfig, excludeAlarms: [alarms.SqsRecommendedAlarmsMetrics.APPROXIMATE_NUMBER_OF_MESSAGES_VISIBLE_ANOMALY],
  });
  const template = Template.fromStack(stack);
  const resources = Object.values(template.findResources('AWS::CloudWatch::Alarm'));
  expect(resources.filter(r => matchesAnomalyMetric(r.Properties, 'ApproximateNumberOfMessagesVisible'))).toHaveLength(0);
  template.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: 'ApproximateNumberOfMessagesVisible', Threshold: 50 });
  template.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: 'ApproximateAgeOfOldestMessage', Threshold: 300 });
});

test('backlog anomaly supports imported queues and independent breaching defaults', () => {
  const { stack } = queueStack();
  const queue = sqs.Queue.fromQueueArn(stack, 'Imported', 'arn:aws:sqs:us-west-2:123456789012:imported');
  new alarms.SqsApproximateNumberOfMessagesVisibleAnomalyAlarm(stack, 'Backlog', { queue, evaluationPeriods: 6 });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    EvaluationPeriods: 6,
    DatapointsToAlarm: 3,
    Metrics: Match.arrayWith([Match.objectLike({
      MetricStat: Match.objectLike({
        Metric: {
          Namespace: 'AWS/SQS', MetricName: 'ApproximateNumberOfMessagesVisible', Dimensions: [{ Name: 'QueueName', Value: 'imported' }],
        },
      }),
    })]),
  });
});

test.each([false, true])('DLQs receive the anomaly alarm only with full-bundle opt-in: %s', fullBundle => {
  const stack = new Stack(new App(), 'TestStack', { env: testEnv });
  const dlq = new alarms.Queue(stack, 'DeadLetterQueue');
  const queue = new alarms.Queue(stack, 'Queue', { deadLetterQueue: { queue: dlq, maxReceiveCount: 3 } });
  Aspects.of(stack).add(new alarms.SqsRecommendedAlarmsAspect({ ...bundleConfig, dlqsGetFullRecommendedAlarms: fullBundle }));
  const template = Template.fromStack(stack);
  const anomalies = Object.values(template.findResources('AWS::CloudWatch::Alarm'))
    .filter(r => matchesAnomalyMetric(r.Properties, 'ApproximateNumberOfMessagesVisible'));
  expect(anomalies).toHaveLength(fullBundle ? 2 : 1);
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    MetricName: 'ApproximateNumberOfMessagesVisible',
    Threshold: fullBundle ? 50 : 1,
    Dimensions: [{ Name: 'QueueName', Value: stack.resolve(dlq.queueName) }],
  });
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    Metrics: Match.arrayWith([Match.objectLike({
      MetricStat: Match.objectLike({
        Metric: Match.objectLike({ Dimensions: [{ Name: 'QueueName', Value: stack.resolve(queue.queueName) }] }),
      }),
    })]),
  });
});

test('backlog evaluation-window errors are attached to the constructed alarm', () => {
  const { stack, queue } = queueStack();
  const alarm = queue.alarmApproximateNumberOfMessagesVisibleAnomaly({ period: Duration.minutes(30), evaluationPeriods: 49 });
  Annotations.fromStack(stack).hasError(`/${alarm.node.path}`, Match.stringLikeRegexp('exceeds one day'));
});
