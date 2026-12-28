import {
  App, Aspects, Duration, Stack,
  aws_cloudfront_origins as origins,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as actions,
  aws_sns as sns,
} from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import { matchesAnomalyMetric } from './anomaly-test-helpers';
import * as alarms from '../src/cloudfront';

const bundleConfig = {
  config5xxErrorRateAlarm: { threshold: 5 },
  configOriginLatencyAlarm: { threshold: 1000 },
};

function distributionStack() {
  const stack = new Stack(new App(), 'TestStack', { env: { account: '123456789012', region: 'us-east-1' } });
  const distribution = new alarms.Distribution(stack, 'Distribution', {
    defaultBehavior: { origin: new origins.HttpOrigin('example.com') },
    publishAdditionalMetrics: true,
  });
  return { stack, distribution };
}

test('origin-latency anomaly defaults use p90 and global CloudFront dimensions alongside the static alarm', () => {
  const { stack, distribution } = distributionStack();
  distribution.alarmOriginLatencyAnomaly();
  distribution.alarmOriginLatency({ threshold: 1000 });
  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    EvaluationPeriods: 3,
    DatapointsToAlarm: 2,
    ComparisonOperator: 'GreaterThanUpperThreshold',
    TreatMissingData: 'missing',
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 2)' }),
      Match.objectLike({
        MetricStat: {
          Metric: {
            Namespace: 'AWS/CloudFront',
            MetricName: 'OriginLatency',
            Dimensions: [{ Name: 'DistributionId', Value: stack.resolve(distribution.distributionId) }, { Name: 'Region', Value: 'Global' }],
          },
          Period: 300,
          Stat: 'p90',
        },
      }),
    ]),
  });
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    MetricName: 'OriginLatency', Threshold: 1000, Period: 60, ExtendedStatistic: 'p90',
  });
});

test('origin-latency anomaly forwards custom timing, low-sample handling, comparison and actions', () => {
  const { stack, distribution } = distributionStack();
  const action = new actions.SnsAction(new sns.Topic(stack, 'Topic'));
  distribution.alarmOriginLatencyAnomaly({
    period: Duration.minutes(10),
    evaluationPeriods: 6,
    datapointsToAlarm: 4,
    stdDevs: 5,
    evaluateLowSampleCountPercentile: 'ignore',
    comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_LOWER_THRESHOLD,
    alarmName: 'CustomLatency',
    alarmDescription: 'Custom description',
    treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    alarmAction: action,
    okAction: action,
    insufficientDataAction: action,
  });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'CustomLatency',
    AlarmDescription: 'Custom description',
    EvaluationPeriods: 6,
    DatapointsToAlarm: 4,
    EvaluateLowSampleCountPercentile: 'ignore',
    ComparisonOperator: 'LessThanLowerThreshold',
    TreatMissingData: 'notBreaching',
    AlarmActions: [Match.anyValue()],
    OKActions: [Match.anyValue()],
    InsufficientDataActions: [Match.anyValue()],
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 5)' }),
      Match.objectLike({ MetricStat: Match.objectLike({ Period: 600 }) }),
    ]),
  });
});

test.each(['bundle', 'aspect'])('origin-latency anomaly inherits actions and missing data through the %s', entry => {
  const { stack, distribution } = distributionStack();
  const action = new actions.SnsAction(new sns.Topic(stack, 'DefaultTopic'));
  const config = {
    ...bundleConfig,
    defaultAlarmAction: action,
    defaultOkAction: action,
    defaultInsufficientDataAction: action,
    treatMissingData: cloudwatch.TreatMissingData.IGNORE,
    configOriginLatencyAnomalyAlarm: { treatMissingData: undefined },
  };
  if (entry === 'bundle') distribution.applyRecommendedAlarms(config);
  else Aspects.of(stack).add(new alarms.CloudFrontRecommendedAlarmsAspect(config));
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    TreatMissingData: 'ignore',
    AlarmActions: [{ Ref: Match.stringLikeRegexp('^DefaultTopic') }],
    OKActions: [{ Ref: Match.stringLikeRegexp('^DefaultTopic') }],
    InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^DefaultTopic') }],
    Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Stat: 'p90' }) })]),
  });
});

test('origin-latency anomaly overrides bundle actions and prefixes shared custom names per distribution', () => {
  const { stack, distribution } = distributionStack();
  const other = new alarms.Distribution(stack, 'OtherDistribution', {
    defaultBehavior: { origin: new origins.HttpOrigin('example.org') }, publishAdditionalMetrics: true,
  });
  const defaultAction = new actions.SnsAction(new sns.Topic(stack, 'DefaultTopic'));
  const customAction = new actions.SnsAction(new sns.Topic(stack, 'CustomTopic'));
  Aspects.of(stack).add(new alarms.CloudFrontRecommendedAlarmsAspect({
    ...bundleConfig,
    defaultAlarmAction: defaultAction,
    defaultOkAction: defaultAction,
    defaultInsufficientDataAction: defaultAction,
    treatMissingData: cloudwatch.TreatMissingData.MISSING,
    configOriginLatencyAnomalyAlarm: {
      alarmName: 'SharedLatency',
      treatMissingData: cloudwatch.TreatMissingData.IGNORE,
      alarmAction: customAction,
      okAction: customAction,
      insufficientDataAction: customAction,
    },
  }));
  const template = Template.fromStack(stack);
  for (const resource of [distribution, other]) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: stack.resolve(`${resource.distributionId} - SharedLatency`),
      TreatMissingData: 'ignore',
      AlarmActions: [{ Ref: Match.stringLikeRegexp('^CustomTopic') }],
      OKActions: [{ Ref: Match.stringLikeRegexp('^CustomTopic') }],
      InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^CustomTopic') }],
      Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Stat: 'p90' }) })]),
    });
  }
});

test('origin-latency anomaly can be excluded without excluding the static origin-latency alarm', () => {
  const { stack } = distributionStack();
  Aspects.of(stack).add(new alarms.CloudFrontRecommendedAlarmsAspect({
    ...bundleConfig, configOriginLatencyAnomalyAlarm: {}, excludeAlarms: [alarms.CloudFrontRecommendedAlarmsMetrics.ORIGIN_LATENCY_ANOMALY],
  }));
  const resources = Object.values(Template.fromStack(stack).findResources('AWS::CloudWatch::Alarm'));
  expect(resources.filter(r => matchesAnomalyMetric(r.Properties, 'OriginLatency'))).toHaveLength(0);
  expect(resources.filter(r => r.Properties.MetricName === 'OriginLatency')).toHaveLength(1);
});

test('origin-latency anomaly keeps the breaching default independent of evaluation periods', () => {
  const { stack, distribution } = distributionStack();
  new alarms.CloudFrontDistributionOriginLatencyAnomalyAlarm(stack, 'Latency', { distribution, evaluationPeriods: 6 });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', { EvaluationPeriods: 6, DatapointsToAlarm: 2 });
});

test('origin-latency anomaly relies on CDK to enforce additional-metric and region prerequisites', () => {
  const stack = new Stack(new App(), 'TestStack', { env: { account: '123456789012', region: 'us-west-2' } });
  const distribution = new alarms.Distribution(stack, 'Distribution', {
    defaultBehavior: { origin: new origins.HttpOrigin('example.com') }, publishAdditionalMetrics: true,
  });
  expect(() => distribution.alarmOriginLatencyAnomaly()).toThrow('Cannot create an Alarm');
  const withoutMetrics = new alarms.Distribution(stack, 'WithoutMetrics', {
    defaultBehavior: { origin: new origins.HttpOrigin('example.org') },
  });
  expect(() => withoutMetrics.alarmOriginLatencyAnomaly()).toThrow('publishAdditionalMetrics');
});

test('origin-latency evaluation-window errors are attached to the constructed alarm', () => {
  const { stack, distribution } = distributionStack();
  const alarm = distribution.alarmOriginLatencyAnomaly({ period: Duration.minutes(30), evaluationPeriods: 49 });
  Annotations.fromStack(stack).hasError(`/${alarm.node.path}`, Match.stringLikeRegexp('exceeds one day'));
});

const requestConfig = { ...bundleConfig, configRequestsAnomalyAlarm: {} };

test('request-volume anomaly uses Average without requiring additional metrics', () => {
  const stack = new Stack(new App(), 'RequestsStack', { env: { account: '123456789012', region: 'us-east-1' } });
  const distribution = new alarms.Distribution(stack, 'Distribution', {
    defaultBehavior: { origin: new origins.HttpOrigin('example.com') },
  });
  distribution.alarmRequestsAnomaly();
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
          Metric: {
            Namespace: 'AWS/CloudFront',
            MetricName: 'Requests',
            Dimensions: [
              { Name: 'DistributionId', Value: stack.resolve(distribution.distributionId) }, { Name: 'Region', Value: 'Global' },
            ],
          },
          Period: 300,
          Stat: 'Average',
        },
      }),
    ]),
  });
});

test('request-volume anomaly forwards custom settings and annotates invalid windows', () => {
  const { stack, distribution } = distributionStack();
  const action = new actions.SnsAction(new sns.Topic(stack, 'Topic'));
  const alarm = distribution.alarmRequestsAnomaly({
    period: Duration.minutes(30),
    evaluationPeriods: 49,
    datapointsToAlarm: 4,
    stdDevs: 5,
    comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_LOWER_THRESHOLD,
    treatMissingData: cloudwatch.TreatMissingData.IGNORE,
    alarmName: 'Traffic',
    alarmDescription: 'Traffic drift',
    alarmAction: action,
    okAction: action,
    insufficientDataAction: action,
  });
  Annotations.fromStack(stack).hasError(`/${alarm.node.path}`, Match.stringLikeRegexp('exceeds one day'));
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'Traffic',
    AlarmDescription: 'Traffic drift',
    EvaluationPeriods: 49,
    DatapointsToAlarm: 4,
    ComparisonOperator: 'LessThanLowerThreshold',
    TreatMissingData: 'ignore',
    AlarmActions: [Match.anyValue()],
    OKActions: [Match.anyValue()],
    InsufficientDataActions: [Match.anyValue()],
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 5)' }),
      Match.objectLike({ MetricStat: Match.objectLike({ Period: 1800 }) }),
    ]),
  });
});

test.each([['bundle', false], ['aspect', false], ['bundle', true], ['aspect', true]] as const)('request-volume anomaly uses the %s with all actions overridden: %s', (entry, overrideAllActions) => {
  const { stack, distribution } = distributionStack();
  new alarms.Distribution(stack, 'Other', { defaultBehavior: { origin: new origins.HttpOrigin('example.org') } });
  const action = new actions.SnsAction(new sns.Topic(stack, 'Topic'));
  const override = new actions.SnsAction(new sns.Topic(stack, 'Override'));
  const config = {
    ...requestConfig,
    defaultAlarmAction: action,
    defaultOkAction: action,
    defaultInsufficientDataAction: action,
    treatMissingData: cloudwatch.TreatMissingData.IGNORE,
    excludeAlarms: [alarms.CloudFrontRecommendedAlarmsMetrics.ORIGIN_LATENCY],
    configRequestsAnomalyAlarm: {
      alarmName: 'Traffic',
      alarmAction: override,
      treatMissingData: undefined,
      ...(overrideAllActions ? { okAction: override, insufficientDataAction: override } : {}),
    },
  };
  if (entry === 'bundle') distribution.applyRecommendedAlarms(config);
  else Aspects.of(stack).add(new alarms.CloudFrontRecommendedAlarmsAspect(config));
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: stack.resolve(`${distribution.distributionId} - Traffic`),
    TreatMissingData: 'ignore',
    AlarmActions: [{ Ref: Match.stringLikeRegexp('^Override') }],
    OKActions: [{ Ref: Match.stringLikeRegexp(overrideAllActions ? '^Override' : '^Topic') }],
    InsufficientDataActions: [{ Ref: Match.stringLikeRegexp(overrideAllActions ? '^Override' : '^Topic') }],
  });
});

test.each(['bundle', 'aspect'])('new CloudFront anomalies are opt-in and exclusions take precedence in the %s', entry => {
  for (const region of ['us-east-1', 'us-east-2', 'us-west-2']) {
    for (const publishAdditionalMetrics of [false, true]) {
      const stack = new Stack(new App(), 'Upgrade', { env: { account: '123456789012', region } });
      const distribution = new alarms.Distribution(stack, 'Distribution', {
        defaultBehavior: { origin: new origins.HttpOrigin('example.com') }, publishAdditionalMetrics,
      });
      const config = { ...bundleConfig, excludeAlarms: [alarms.CloudFrontRecommendedAlarmsMetrics.ORIGIN_LATENCY] };
      if (entry === 'bundle') distribution.applyRecommendedAlarms(config);
      else Aspects.of(stack).add(new alarms.CloudFrontRecommendedAlarmsAspect(config));
      Template.fromStack(stack).resourceCountIs('AWS::CloudWatch::Alarm', 1);
    }
  }
  const { stack, distribution } = distributionStack();
  const config = {
    ...requestConfig,
    configOriginLatencyAnomalyAlarm: {},
    excludeAlarms: [
      alarms.CloudFrontRecommendedAlarmsMetrics.ORIGIN_LATENCY_ANOMALY, alarms.CloudFrontRecommendedAlarmsMetrics.REQUESTS_ANOMALY,
    ],
  };
  if (entry === 'bundle') distribution.applyRecommendedAlarms(config);
  else Aspects.of(stack).add(new alarms.CloudFrontRecommendedAlarmsAspect(config));
  Template.fromStack(stack).resourceCountIs('AWS::CloudWatch::Alarm', 2);
});
