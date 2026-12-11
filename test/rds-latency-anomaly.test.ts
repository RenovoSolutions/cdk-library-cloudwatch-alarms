import {
  App,
  CfnParameter,
  Aspects,
  Duration,
  Stack,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as actions,
  aws_ec2 as ec2,
  aws_rds as rds,
  aws_sns as sns,
} from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { matchesAnomalyMetric } from './anomaly-test-helpers';
import * as alarms from '../src/rds';

const cases = [
  {
    metricName: 'ReadLatency',
    metric: alarms.RdsRecommendedAlarmsMetrics.INSTANCE_READ_LATENCY_ANOMALY,
    Alarm: alarms.RdsInstanceReadLatencyAnomalyAlarm,
    method: 'alarmReadLatencyAnomaly',
    config: 'configReadLatencyAnomalyAlarm',
  },
  {
    metricName: 'WriteLatency',
    metric: alarms.RdsRecommendedAlarmsMetrics.INSTANCE_WRITE_LATENCY_ANOMALY,
    Alarm: alarms.RdsInstanceWriteLatencyAnomalyAlarm,
    method: 'alarmWriteLatencyAnomaly',
    config: 'configWriteLatencyAnomalyAlarm',
  },
] as const;

const testEnv = { account: '123456789012', region: 'us-east-1' };
const instanceConfig: alarms.RdsInstanceRecommendedAlarmsConfig = {
  configDatabaseConnectionsAlarm: { threshold: 10 },
  configFreeableMemoryAlarm: { threshold: 100 },
  configFreeLocalStorageAlarm: { threshold: 100 },
  configFreeStorageSpaceAlarm: { threshold: 100 },
  configReadLatencyAlarm: { threshold: 0.02 },
  configWriteLatencyAlarm: { threshold: 0.02 },
  configDbLoadAlarm: { threshold: 4 },
};

function databaseStack() {
  const stack = new Stack(new App(), 'TestStack', { env: testEnv });
  const vpc = new ec2.Vpc(stack, 'Vpc');
  const databaseInstance = new alarms.DatabaseInstance(stack, 'Database', {
    instanceIdentifier: 'database',
    engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16_4 }),
    vpc,
  });
  return { stack, databaseInstance };
}

test.each(cases)('$metricName anomaly defaults use the instance dimension and Average statistic in seconds', ({ Alarm, metricName }) => {
  const stack = new Stack();
  new Alarm(stack, 'Latency', { instanceIdentifier: 'database' });
  const template = Template.fromStack(stack);
  expect(template.toJSON()).toMatchSnapshot();
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: `database - ${metricName}Anomaly`,
    ComparisonOperator: 'GreaterThanUpperThreshold',
    EvaluationPeriods: 3,
    DatapointsToAlarm: 2,
    TreatMissingData: 'missing',
    AlarmActions: Match.absent(),
    OKActions: Match.absent(),
    InsufficientDataActions: Match.absent(),
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 2)' }),
      Match.objectLike({
        MetricStat: {
          Period: 300,
          Stat: 'Average',
          Metric: { Namespace: 'AWS/RDS', MetricName: metricName, Dimensions: [{ Name: 'DBInstanceIdentifier', Value: 'database' }] },
        },
      }),
    ]),
  });
});

test.each(cases)('$metricName anomaly helper passes custom metric settings, comparison, and all actions', ({ method, metricName }) => {
  const { stack, databaseInstance } = databaseStack();
  const action = new actions.SnsAction(new sns.Topic(stack, 'Topic'));
  databaseInstance[method]({
    alarmName: 'CustomLatencyAnomaly',
    alarmDescription: 'Custom latency description',
    period: Duration.minutes(2),
    stdDevs: 4,
    evaluationPeriods: 5,
    datapointsToAlarm: 3,
    comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_LOWER_OR_GREATER_THAN_UPPER_THRESHOLD,
    treatMissingData: cloudwatch.TreatMissingData.IGNORE,
    alarmAction: action,
    okAction: action,
    insufficientDataAction: action,
  });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'CustomLatencyAnomaly',
    AlarmDescription: 'Custom latency description',
    ComparisonOperator: 'LessThanLowerOrGreaterThanUpperThreshold',
    EvaluationPeriods: 5,
    DatapointsToAlarm: 3,
    TreatMissingData: 'ignore',
    AlarmActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
    OKActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
    InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 4)' }),
      Match.objectLike({ MetricStat: Match.objectLike({ Period: 120, Stat: 'Average', Metric: Match.objectLike({ MetricName: metricName }) }) }),
    ]),
  });
});

test.each(cases)('$metricName anomaly accepts imported instances and gives an explicit identifier precedence', ({ Alarm, metricName }) => {
  const stack = new Stack();
  const databaseInstance = rds.DatabaseInstance.fromDatabaseInstanceAttributes(stack, 'Imported', {
    instanceIdentifier: 'imported-database', instanceEndpointAddress: 'database.example.com', port: 5432, securityGroups: [],
  });
  new Alarm(stack, 'ImportedAlarm', { databaseInstance });
  new Alarm(stack, 'ExplicitAlarm', { databaseInstance, instanceIdentifier: 'explicit-database' });
  const template = Template.fromStack(stack);
  for (const instanceIdentifier of ['imported-database', 'explicit-database']) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: `${instanceIdentifier} - ${metricName}Anomaly`,
      Metrics: Match.arrayWith([
        Match.objectLike({
          MetricStat: Match.objectLike({
            Metric: {
              Namespace: 'AWS/RDS', MetricName: metricName, Dimensions: [{ Name: 'DBInstanceIdentifier', Value: instanceIdentifier }],
            },
          }),
        }),
      ]),
    });
  }
});

test.each(cases)('$metricName anomaly Aspect settings override default actions and missing-data treatment', ({ config, metricName }) => {
  const { stack, databaseInstance } = databaseStack();
  const defaultAction = new actions.SnsAction(new sns.Topic(stack, 'DefaultTopic'));
  const action = new actions.SnsAction(new sns.Topic(stack, 'CustomTopic'));
  Aspects.of(stack).add(new alarms.RdsInstanceRecommendedAlarmsAspect({
    ...instanceConfig,
    defaultAlarmAction: defaultAction,
    defaultOkAction: defaultAction,
    defaultInsufficientDataAction: defaultAction,
    treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    [config]: {
      alarmName: 'AspectLatencyAnomaly',
      period: Duration.minutes(10),
      stdDevs: 5,
      treatMissingData: cloudwatch.TreatMissingData.IGNORE,
      alarmAction: action,
      okAction: action,
      insufficientDataAction: action,
    },
  }));
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: stack.resolve(`${databaseInstance.instanceIdentifier} - AspectLatencyAnomaly`),
    TreatMissingData: 'ignore',
    AlarmActions: [{ Ref: Match.stringLikeRegexp('^CustomTopic') }],
    OKActions: [{ Ref: Match.stringLikeRegexp('^CustomTopic') }],
    InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^CustomTopic') }],
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 5)' }),
      Match.objectLike({ MetricStat: Match.objectLike({ Period: 600, Metric: Match.objectLike({ MetricName: metricName }) }) }),
    ]),
  });
});

test.each(cases)('$metricName anomaly can be excluded without removing its static latency alarm', ({ metric, metricName }) => {
  const { stack, databaseInstance } = databaseStack();
  databaseInstance.applyRecommendedAlarms({ ...instanceConfig, excludeAlarms: [metric] });
  const template = Template.fromStack(stack);
  expect(Object.values(template.findResources('AWS::CloudWatch::Alarm'))
    .filter(resource => matchesAnomalyMetric(resource.Properties, metricName))).toHaveLength(0);
  template.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: metricName, Threshold: 0.02 });
});

test('Aurora forwards latency anomaly settings and default actions to each writer and reader instance', () => {
  const stack = new Stack(new App(), 'TestStack', { env: testEnv });
  const cluster = rds.DatabaseCluster.fromDatabaseClusterAttributes(stack, 'Cluster', {
    clusterIdentifier: 'cluster', instanceIdentifiers: ['writer', 'reader'], port: 5432, securityGroups: [],
  });
  const action = new actions.SnsAction(new sns.Topic(stack, 'Topic'));
  new alarms.RdsAuroraRecommendedAlarms(stack, 'Alarms', {
    ...instanceConfig,
    databaseCluster: cluster,
    defaultAlarmAction: action,
    defaultOkAction: action,
    defaultInsufficientDataAction: action,
    treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    configReadLatencyAnomalyAlarm: { period: Duration.minutes(2), alarmName: 'CustomReadLatency' },
    configWriteLatencyAnomalyAlarm: { period: Duration.minutes(10), alarmName: 'CustomWriteLatency' },
  });
  const template = Template.fromStack(stack);
  for (const instanceIdentifier of ['writer', 'reader']) {
    for (const [metricName, period] of [['ReadLatency', 120], ['WriteLatency', 600]]) {
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: `${instanceIdentifier} - Custom${metricName}`,
        TreatMissingData: 'notBreaching',
        AlarmActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
        OKActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
        InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
        Metrics: Match.arrayWith([
          Match.objectLike({
            MetricStat: Match.objectLike({
              Period: period,
              Metric: {
                Namespace: 'AWS/RDS', MetricName: metricName, Dimensions: [{ Name: 'DBInstanceIdentifier', Value: instanceIdentifier }],
              },
            }),
          }),
        ]),
      });
    }
  }
});

test.each(cases)('$metricName anomaly validates the instance identifier and evaluation window', ({ Alarm }) => {
  const stack = new Stack();
  expect(() => new Alarm(stack, 'MissingInstance', {})).toThrow('Either instanceIdentifier or databaseInstance must be specified.');
  expect(() => new Alarm(stack, 'LongWindow', { instanceIdentifier: 'database', period: Duration.minutes(30), evaluationPeriods: 49 })).toThrow('maximum evaluation window');
});

test.each(cases)('$metricName anomaly derives the breaching count and accepts one-minute periods', ({ Alarm }) => {
  for (const evaluationPeriods of [1, 2, 6]) {
    const stack = new Stack();
    new Alarm(stack, 'Latency', { instanceIdentifier: 'database', evaluationPeriods, period: Duration.minutes(1) });
    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationPeriods: evaluationPeriods,
      DatapointsToAlarm: Math.max(1, evaluationPeriods - 1),
      Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Period: 60 }) })]),
    });
  }
});

test.each(cases)('$metricName anomaly rejects invalid periods and breaching counts', ({ Alarm }) => {
  for (const seconds of [30, 90]) {
    const stack = new Stack();
    expect(() => new Alarm(stack, 'Latency', { instanceIdentifier: 'database', period: Duration.seconds(seconds) }))
      .toThrow('must be a whole number of minutes and at least one minute');
  }
  const stack = new Stack();
  expect(() => new Alarm(stack, 'Latency', { instanceIdentifier: 'database', evaluationPeriods: 3, datapointsToAlarm: 4 }))
    .toThrow('must not exceed evaluationPeriods');
});

test.each(cases)('$metricName anomaly inherits the bundle policy when its setting is explicitly undefined', ({ config, metricName }) => {
  const { stack, databaseInstance } = databaseStack();
  databaseInstance.applyRecommendedAlarms({
    ...instanceConfig,
    treatMissingData: cloudwatch.TreatMissingData.IGNORE,
    [config]: { treatMissingData: undefined },
  });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    TreatMissingData: 'ignore',
    Metrics: Match.arrayWith([
      Match.objectLike({ MetricStat: Match.objectLike({ Metric: Match.objectLike({ MetricName: metricName }) }) }),
    ]),
  });
});

test.each(cases)('$metricName anomaly Aspect prefixes shared custom names with each instance identifier', ({ config, metricName }) => {
  const { stack, databaseInstance } = databaseStack();
  const otherInstance = new alarms.DatabaseInstance(stack, 'OtherDatabase', {
    instanceIdentifier: 'other-database',
    engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.VER_16_4 }),
    vpc: new ec2.Vpc(stack, 'OtherVpc'),
  });
  Aspects.of(stack).add(new alarms.RdsInstanceRecommendedAlarmsAspect({
    ...instanceConfig,
    [config]: { alarmName: 'SharedLatencyAnomaly' },
  }));
  const template = Template.fromStack(stack);
  for (const instance of [databaseInstance, otherInstance]) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: stack.resolve(`${instance.instanceIdentifier} - SharedLatencyAnomaly`),
      Metrics: Match.arrayWith([
        Match.objectLike({ MetricStat: Match.objectLike({ Metric: Match.objectLike({ MetricName: metricName }) }) }),
      ]),
    });
  }
});

test.each(cases)('$metricName anomaly accepts CloudFormation-backed counts', ({ Alarm }) => {
  for (const explicitBreachingCount of [false, true]) {
    const stack = new Stack();
    const evaluationPeriods = new CfnParameter(stack, 'Periods', { type: 'Number' }).valueAsNumber;
    new Alarm(stack, 'Latency', {
      instanceIdentifier: 'database', evaluationPeriods, datapointsToAlarm: explicitBreachingCount ? 2 : undefined,
    });
    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationPeriods: { Ref: 'Periods' },
      DatapointsToAlarm: explicitBreachingCount ? 2 : Match.absent(),
    });
  }
});

test.each(cases)('$metricName anomaly accepts hourly windows longer than one day', ({ Alarm }) => {
  const stack = new Stack();
  new Alarm(stack, 'Latency', { instanceIdentifier: 'database', period: Duration.hours(1), evaluationPeriods: 48 });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    EvaluationPeriods: 48,
    DatapointsToAlarm: 47,
    Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Period: 3600 }) })]),
  });
});
