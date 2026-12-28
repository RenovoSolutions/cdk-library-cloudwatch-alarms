import {
  App, Aspects, Duration, Stack,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as actions,
  aws_sns as sns,
} from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import { matchesAnomalyMetric } from './anomaly-test-helpers';
import * as alarms from '../src/sns';

const cases = [
  {
    metricName: 'NumberOfMessagesPublished',
    method: 'alarmNumberOfMessagesPublishedAnomaly',
    config: 'configNumberOfMessagesPublishedAnomalyAlarm',
    metric: alarms.SnsRecommendedAlarmsMetrics.NUMBER_OF_MESSAGES_PUBLISHED_ANOMALY,
    Alarm: alarms.SnsNumberOfMessagesPublishedAnomalyAlarm,
  },
  {
    metricName: 'NumberOfNotificationsDelivered',
    method: 'alarmNumberOfNotificationsDeliveredAnomaly',
    config: 'configNumberOfNotificationsDeliveredAnomalyAlarm',
    metric: alarms.SnsRecommendedAlarmsMetrics.NUMBER_OF_NOTIFICATIONS_DELIVERED_ANOMALY,
    Alarm: alarms.SnsNumberOfNotificationsDeliveredAnomalyAlarm,
  },
] as const;

const bundleConfig = {
  configNumberOfMessagesPublishedAlarm: { threshold: 1 },
  configNumberOfNotificationsDeliveredAlarm: { threshold: 1 },
  configNumberOfNotificationsFailedAlarm: { threshold: 0 },
};

function topicStack() {
  const stack = new Stack(new App(), 'TestStack', { env: { account: '123456789012', region: 'us-west-2' } });
  const topic = new alarms.Topic(stack, 'Topic');
  return { stack, topic };
}

test.each(cases)('$metricName anomaly defaults use Average, topic dimensions and both bands', ({ metricName, method }) => {
  const { stack, topic } = topicStack();
  topic[method]();
  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    EvaluationPeriods: 4,
    DatapointsToAlarm: 3,
    TreatMissingData: 'missing',
    ComparisonOperator: 'LessThanLowerOrGreaterThanUpperThreshold',
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 2)' }),
      Match.objectLike({
        MetricStat: {
          Metric: { Namespace: 'AWS/SNS', MetricName: metricName, Dimensions: [{ Name: 'TopicName', Value: stack.resolve(topic.topicName) }] },
          Period: 300,
          Stat: 'Average',
        },
      }),
    ]),
  });
});

test.each(cases)('$metricName anomaly supports custom settings, lower-band detection and all action types', ({ metricName, Alarm }) => {
  const { stack, topic } = topicStack();
  const action = new actions.SnsAction(new sns.Topic(stack, 'Destination'));
  new Alarm(stack, 'Anomaly', {
    topic,
    alarmName: 'CustomAnomaly',
    alarmDescription: 'Custom description',
    period: Duration.minutes(10),
    evaluationPeriods: 6,
    datapointsToAlarm: 4,
    stdDevs: 5,
    comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_LOWER_THRESHOLD,
    treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    alarmAction: action,
    okAction: action,
    insufficientDataAction: action,
  });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'CustomAnomaly',
    AlarmDescription: 'Custom description',
    EvaluationPeriods: 6,
    DatapointsToAlarm: 4,
    ComparisonOperator: 'LessThanLowerThreshold',
    TreatMissingData: 'notBreaching',
    AlarmActions: [Match.anyValue()],
    OKActions: [Match.anyValue()],
    InsufficientDataActions: [Match.anyValue()],
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 5)' }),
      Match.objectLike({ MetricStat: Match.objectLike({ Period: 600, Metric: Match.objectLike({ MetricName: metricName }) }) }),
    ]),
  });
});

test.each(cases)('$metricName anomaly inherits bundle and Aspect actions and explicit-undefined missing-data settings', ({ metricName, config }) => {
  for (const useAspect of [false, true]) {
    const { stack, topic } = topicStack();
    const action = new actions.SnsAction(new sns.Topic(stack, 'Destination'));
    const settings = {
      ...bundleConfig,
      defaultAlarmAction: action,
      defaultOkAction: action,
      defaultInsufficientDataAction: action,
      treatMissingData: cloudwatch.TreatMissingData.IGNORE,
      [config]: { treatMissingData: undefined },
    };
    if (useAspect) Aspects.of(stack).add(new alarms.SnsRecommendedAlarmsAspect(settings));
    else topic.applyRecommendedAlarms(settings);
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      TreatMissingData: 'ignore',
      AlarmActions: [{ Ref: Match.stringLikeRegexp('^Destination') }],
      OKActions: [{ Ref: Match.stringLikeRegexp('^Destination') }],
      InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^Destination') }],
      Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Metric: Match.objectLike({ MetricName: metricName }) }) })]),
    });
    template.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: metricName, Statistic: 'Sum', Threshold: 1 });
  }
});

test.each(cases)('$metricName anomaly overrides bundle settings and prefixes shared names per topic', ({ metricName, config }) => {
  const { stack, topic } = topicStack();
  const other = new alarms.Topic(stack, 'OtherTopic');
  const defaultAction = new actions.SnsAction(new sns.Topic(stack, 'DefaultDestination'));
  const customAction = new actions.SnsAction(new sns.Topic(stack, 'CustomDestination'));
  Aspects.of(stack).add(new alarms.SnsRecommendedAlarmsAspect({
    ...bundleConfig,
    defaultAlarmAction: defaultAction,
    defaultOkAction: defaultAction,
    defaultInsufficientDataAction: defaultAction,
    treatMissingData: cloudwatch.TreatMissingData.MISSING,
    [config]: {
      alarmName: 'SharedAnomaly',
      treatMissingData: cloudwatch.TreatMissingData.IGNORE,
      alarmAction: customAction,
      okAction: customAction,
      insufficientDataAction: customAction,
    },
  }));
  const template = Template.fromStack(stack);
  for (const resource of [topic, other]) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: stack.resolve(`${resource.topicName} - SharedAnomaly`),
      TreatMissingData: 'ignore',
      AlarmActions: [{ Ref: Match.stringLikeRegexp('^CustomDestination') }],
      OKActions: [{ Ref: Match.stringLikeRegexp('^CustomDestination') }],
      InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^CustomDestination') }],
      Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Metric: Match.objectLike({ MetricName: metricName }) }) })]),
    });
  }
});

test.each(cases)('$metricName anomaly can be excluded while preserving static alarms and the other anomaly', ({ metricName, metric }) => {
  const { stack, topic } = topicStack();
  topic.applyRecommendedAlarms({ ...bundleConfig, configNumberOfNotificationsDeliveredAnomalyAlarm: {}, excludeAlarms: [metric] });
  const resources = Object.values(Template.fromStack(stack).findResources('AWS::CloudWatch::Alarm'));
  expect(resources.filter(r => matchesAnomalyMetric(r.Properties, metricName))).toHaveLength(0);
  expect(resources.filter(r => r.Properties.MetricName === metricName)).toHaveLength(1);
  expect(resources.filter(r => r.Properties.Metrics)).toHaveLength(1);
});

test.each(cases)('$metricName anomaly supports imported topics and independent breaching defaults', ({ metricName, Alarm }) => {
  const { stack } = topicStack();
  const topic = sns.Topic.fromTopicArn(stack, 'Imported', 'arn:aws:sns:us-west-2:123456789012:imported');
  new Alarm(stack, 'Anomaly', { topic, evaluationPeriods: 6 });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    EvaluationPeriods: 6,
    DatapointsToAlarm: 3,
    Metrics: Match.arrayWith([Match.objectLike({
      MetricStat: Match.objectLike({
        Metric: { Namespace: 'AWS/SNS', MetricName: metricName, Dimensions: [{ Name: 'TopicName', Value: 'imported' }] },
      }),
    })]),
  });
});

test.each(cases)('$metricName evaluation-window errors are attached to the constructed alarm', ({ method }) => {
  const { stack, topic } = topicStack();
  const alarm = topic[method]({ period: Duration.minutes(30), evaluationPeriods: 49 });
  Annotations.fromStack(stack).hasError(`/${alarm.node.path}`, Match.stringLikeRegexp('exceeds one day'));
});


test.each(['bundle', 'aspect'])('SNS delivery anomaly is opt-in while publishing remains enabled in the %s', entry => {
  for (const enableDelivery of [false, true]) {
    const { stack, topic } = topicStack();
    const config = {
      ...bundleConfig,
      ...(enableDelivery ? { configNumberOfNotificationsDeliveredAnomalyAlarm: {} } : {}),
    };
    if (entry === 'bundle') topic.applyRecommendedAlarms(config);
    else Aspects.of(stack).add(new alarms.SnsRecommendedAlarmsAspect(config));
    const resources = Object.values(Template.fromStack(stack).findResources('AWS::CloudWatch::Alarm'));
    expect(resources.filter(r => matchesAnomalyMetric(r.Properties, 'NumberOfMessagesPublished'))).toHaveLength(1);
    expect(resources.filter(r => matchesAnomalyMetric(r.Properties, 'NumberOfNotificationsDelivered'))).toHaveLength(enableDelivery ? 1 : 0);
    expect(resources.filter(r => r.Properties.MetricName === 'NumberOfNotificationsDelivered')).toHaveLength(1);
  }
});
