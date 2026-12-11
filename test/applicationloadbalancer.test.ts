import {
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as cloudwatch_actions,
  aws_ec2 as ec2,
  aws_sns as sns,
  Aspects,
  App,
  CfnParameter,
  Duration,
  Stack,
  StackProps,
} from 'aws-cdk-lib';
import {
  Match,
  Template,
} from 'aws-cdk-lib/assertions';
import { AnomalyMetricEntry, matchesAnomalyMetric } from './anomaly-test-helpers';
import * as applicationloadbalancerAlarms from '../src/applicationloadbalancer';

const anomalyMetricNames: Record<string, string> = {
  [applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.TARGET_RESPONSE_TIME_ANOMALY]: 'TargetResponseTime',
  [applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.REQUEST_COUNT_ANOMALY]: 'RequestCount',
};

function alarmMatchesMetric(properties: { MetricName?: string; Metrics?: AnomalyMetricEntry[] }, metricName: string): boolean {
  const underlyingMetric = anomalyMetricNames[metricName] ?? metricName;
  return properties.MetricName === underlyingMetric || matchesAnomalyMetric(properties, underlyingMetric);
}

class ApplicationLoadBalancerStack extends Stack {

  public readonly vpc: ec2.Vpc;
  public readonly loadBalancer: applicationloadbalancerAlarms.ApplicationLoadBalancer;

  constructor(scope: App, id: string, props?: StackProps) {
    super(scope, id, props);

    this.vpc = new ec2.Vpc(this, 'VPC');

    this.loadBalancer = new applicationloadbalancerAlarms.ApplicationLoadBalancer(this, 'ALB', {
      vpc: this.vpc,
      internetFacing: true,
    });
  }
}

test('ApplicationLoadBalancerSnapshot', () => {
  const app = new App();
  const appAspects = Aspects.of(app);

  appAspects.add(
    new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({}),
  );

  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();
});

test('ApplicationLoadBalancerSnapshotWithExclusion', () => {
  const app = new App();
  const appAspects = Aspects.of(app);

  appAspects.add(
    new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({
      excludeAlarms: [applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_ELB_4XX_COUNT],
    }),
  );

  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();
});

test('SnapshotForApplicationLoadBalancerConstruct', () => {
  const app = new App();
  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  stack.loadBalancer.applyRecommendedAlarms({});

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();
});

test('ApplicationLoadBalancerSnapshotDefaultActionsInUse', () => {
  const app = new App();
  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  const alarmTopic = new sns.Topic(stack, 'Topic');

  new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarms(stack, 'applicationLoadBalancerAlarms', {
    loadBalancer: stack.loadBalancer,
    defaultAlarmAction: new cloudwatch_actions.SnsAction(alarmTopic),
    defaultOkAction: new cloudwatch_actions.SnsAction(alarmTopic),
    defaultInsufficientDataAction: new cloudwatch_actions.SnsAction(alarmTopic),
  });

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();
});

test('stack should contain load balancer recommended alarms if recommended alarms aspect is applied with no exclusions', () => {
  const app = new App();
  const appAspects = Aspects.of(app);

  appAspects.add(
    new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({}),
  );

  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();

  const numOfMetrics = Object.keys(applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics).length;

  template.resourceCountIs('AWS::CloudWatch::Alarm', numOfMetrics);

  const resources = template.findResources('AWS::CloudWatch::Alarm');

  Object.keys(applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics).forEach(metricKey => {
    const alarms = Object.keys(resources).filter(resourceName => {
      const resource = resources[resourceName];
      const resourceProperties = resource.Properties;
      const metricName = applicationloadbalancerAlarms.
        ApplicationLoadBalancerRecommendedAlarmsMetrics
        [metricKey as keyof typeof applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics];

      return alarmMatchesMetric(resourceProperties, metricName);
    });

    expect(alarms.length).toEqual(1);
  });
});

test('alarms can be applied individually to load balancers using extended construct', () => {
  const app = new App();
  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  stack.loadBalancer.alarmRejectedConnectionCount();
  stack.loadBalancer.alarmHttpCode4xxCount();
  stack.loadBalancer.alarmHttpCode5xxCount();
  stack.loadBalancer.alarmHttpCodeTarget5xxCount();
  stack.loadBalancer.alarmTargetResponseTimeAnomaly();
  stack.loadBalancer.alarmRequestCountAnomaly();

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();

  const numOfMetrics = Object.keys(applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics).length;

  template.resourceCountIs('AWS::CloudWatch::Alarm', numOfMetrics);

  const resources = template.findResources('AWS::CloudWatch::Alarm');

  Object.keys(applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics).forEach(metricKey => {
    const alarms = Object.keys(resources).filter(resourceName => {
      const resource = resources[resourceName];
      const resourceProperties = resource.Properties;
      const metricName = applicationloadbalancerAlarms.
        ApplicationLoadBalancerRecommendedAlarmsMetrics
        [metricKey as keyof typeof applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics];

      return alarmMatchesMetric(resourceProperties, metricName);
    });

    expect(alarms.length).toBe(1);
  });
});

test('when an resource is excluded from the aspect config it should not have alarms', () => {
  const app = new App();
  const stack = new Stack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  const appAspects = Aspects.of(app);

  appAspects.add(
    new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({
      excludeResources: ['ALB1'],
    }),
  );

  const vpc = new ec2.Vpc(stack, 'VPC');

  new applicationloadbalancerAlarms.ApplicationLoadBalancer(stack, 'ALB1', {
    vpc,
    internetFacing: true,
  });

  new applicationloadbalancerAlarms.ApplicationLoadBalancer(stack, 'ALB2', {
    vpc,
    internetFacing: false,
  });

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();

  const numOfMetrics = Object.keys(applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics).length;

  const resources = template.findResources('AWS::CloudWatch::Alarm');
  expect(Object.keys(resources).length).toEqual(numOfMetrics);

  ['ALB1', 'ALB2'].forEach(albName => {
    Object.keys(applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics).forEach(metricKey => {
      const alarms = Object.keys(resources).filter(resourceName => {
        const resource = resources[resourceName];
        const resourceProperties = resource.Properties;
        const metricName = applicationloadbalancerAlarms.
          ApplicationLoadBalancerRecommendedAlarmsMetrics
          [metricKey as keyof typeof applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics];

        return resourceName.startsWith(albName) && alarmMatchesMetric(resourceProperties, metricName);
      });
      if (albName === 'ALB1') {
        expect(alarms.length).toEqual(0);
      } else {
        expect(alarms.length).toEqual(1);
      }
    });
  });
});

test('optional alarm configurations can be overwritten', () => {
  const app = new App();
  const appAspects = Aspects.of(app);
  const stack = new Stack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  const topic = new sns.Topic(stack, 'Topic');
  const topicAction = new cloudwatch_actions.SnsAction(topic);

  appAspects.add(
    new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({
      configRejectedConnectionCountAlarm: {
        alarmName: 'CustomRejectedConnectionCountAlarm',
        threshold: 5,
        period: Duration.minutes(5),
        evaluationPeriods: 10,
        datapointsToAlarm: 10,
        alarmDescription: 'Custom alarm description',
        treatMissingData: cloudwatch.TreatMissingData.IGNORE,
        alarmAction: topicAction,
        okAction: topicAction,
        insufficientDataAction: topicAction,
      },
      configHttpCode4xxCountAlarm: {
        alarmName: 'CustomHttpCode4xxCountAlarm',
        stdDevs: 10,
        period: Duration.minutes(5),
        evaluationPeriods: 10,
        datapointsToAlarm: 10,
        alarmDescription: 'Custom alarm description',
        treatMissingData: cloudwatch.TreatMissingData.IGNORE,
        alarmAction: topicAction,
        okAction: topicAction,
        insufficientDataAction: topicAction,
      },
      configHttpCode5xxCountAlarm: {
        alarmName: 'CustomHttpCode5xxCountAlarm',
        stdDevs: 10,
        period: Duration.minutes(5),
        evaluationPeriods: 10,
        datapointsToAlarm: 10,
        alarmDescription: 'Custom alarm description',
        treatMissingData: cloudwatch.TreatMissingData.IGNORE,
        alarmAction: topicAction,
        okAction: topicAction,
        insufficientDataAction: topicAction,
      },
      configHttpCodeTarget5xxCountAlarm: {
        alarmName: 'CustomHttpCodeTarget5xxCountAlarm',
        threshold: 1,
        period: Duration.minutes(5),
        evaluationPeriods: 10,
        datapointsToAlarm: 10,
        alarmDescription: 'Custom alarm description',
        treatMissingData: cloudwatch.TreatMissingData.IGNORE,
        alarmAction: topicAction,
        okAction: topicAction,
        insufficientDataAction: topicAction,
      },
    }),
  );

  const vpc = new ec2.Vpc(stack, 'VPC');
  new applicationloadbalancerAlarms.ApplicationLoadBalancer(stack, 'ALB', {
    vpc,
    internetFacing: true,
  });

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();

  // Standard alarms
  [
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_TARGET_5XX_COUNT,
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.REJECTED_CONNECTION_COUNT,
  ].forEach(metricName => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', Match.objectLike({
      MetricName: metricName,
      AlarmName: Match.stringLikeRegexp('^Custom.*'),
      Period: 300,
      EvaluationPeriods: 10,
      DatapointsToAlarm: 10,
      AlarmDescription: 'Custom alarm description',
      TreatMissingData: 'ignore',
      AlarmActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
      OKActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
      InsufficientDataActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
    }));
  });

  // Anomaly detection alarms
  [
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_ELB_4XX_COUNT,
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_ELB_5XX_COUNT,
  ].forEach(metricName => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', Match.objectLike({
      AlarmName: Match.stringLikeRegexp('^Custom.*'),
      Metrics: [
        {
          Id: 'expr_1',
          Expression: 'ANOMALY_DETECTION_BAND(m0, 10)',
          Label: 'Anomaly Detection Band',
          ReturnData: true,
        },
        {
          Id: 'm0',
          MetricStat: {
            Metric: {
              Namespace: 'AWS/ApplicationELB',
              MetricName: metricName,
              Dimensions: [
                {
                  Name: 'LoadBalancer',
                  Value: {
                    'Fn::GetAtt': [
                      Match.stringLikeRegexp('^ALB.*'),
                      'LoadBalancerFullName',
                    ],
                  },
                },
              ],
            },
            Period: 300,
            Stat: 'Average',
          },
          ReturnData: true,
        },
      ],
      EvaluationPeriods: 10,
      DatapointsToAlarm: 10,
      AlarmDescription: 'Custom alarm description',
      TreatMissingData: 'ignore',
      AlarmActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
      OKActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
      InsufficientDataActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
    }));
  });
});

test('default actions are applied when no specific actions are provided', () => {
  const app = new App();
  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  const alarmTopic = new sns.Topic(stack, 'Topic');
  const alarmAction = new cloudwatch_actions.SnsAction(alarmTopic);
  const okAction = new cloudwatch_actions.SnsAction(alarmTopic);
  const insufficientDataAction = new cloudwatch_actions.SnsAction(alarmTopic);

  // Create alarms with default actions but no specific actions in the config
  new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarms(stack, 'applicationLoadBalancerAlarms', {
    loadBalancer: stack.loadBalancer,
    defaultAlarmAction: alarmAction,
    defaultOkAction: okAction,
    defaultInsufficientDataAction: insufficientDataAction,
    configRejectedConnectionCountAlarm: {
      threshold: 5,
    },
    configHttpCode4xxCountAlarm: {
      stdDevs: 10,
    },
    configHttpCode5xxCountAlarm: {
      stdDevs: 10,
    },
    configHttpCodeTarget5xxCountAlarm: {
      threshold: 5,
    },
  });

  const template = Template.fromStack(stack);

  // Standard alarms
  [
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_TARGET_5XX_COUNT,
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.REJECTED_CONNECTION_COUNT,
  ].forEach(metricName => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', Match.objectLike({
      MetricName: metricName,
      Threshold: 5,
      AlarmActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
      OKActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
      InsufficientDataActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
    }));
  });

  // Anomaly detection alarms
  [
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_ELB_4XX_COUNT,
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_ELB_5XX_COUNT,
  ].forEach(metricName => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', Match.objectLike({
      Metrics: [
        {
          Id: 'expr_1',
          Expression: 'ANOMALY_DETECTION_BAND(m0, 10)',
          Label: 'Anomaly Detection Band',
          ReturnData: true,
        },
        {
          Id: 'm0',
          MetricStat: {
            Metric: {
              Namespace: 'AWS/ApplicationELB',
              MetricName: metricName,
              Dimensions: [
                {
                  Name: 'LoadBalancer',
                  Value: {
                    'Fn::GetAtt': [
                      Match.stringLikeRegexp('^ALB.*'),
                      'LoadBalancerFullName',
                    ],
                  },
                },
              ],
            },
            Period: 300,
            Stat: 'Average',
          },
          ReturnData: true,
        },
      ],
      AlarmActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
      OKActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
      InsufficientDataActions: [Match.objectLike({ Ref: Match.stringLikeRegexp('^Topic.*') })],
    }));
  });
});

test('AspectWithTreatMissingData', () => {
  const app = new App();
  const appAspects = Aspects.of(app);

  appAspects.add(
    new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    }),
  );

  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', {
    env: {
      account: '123456789012', // not a real account
      region: 'us-east-1',
    },
  });

  const template = Template.fromStack(stack);
  expect(template).toMatchSnapshot();

  // Standard alarms
  [
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_TARGET_5XX_COUNT,
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.REJECTED_CONNECTION_COUNT,
  ].forEach(metricName => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', Match.objectLike({
      MetricName: metricName,
      TreatMissingData: 'notBreaching',
    }));
  });

  // Anomaly detection alarms
  [
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_ELB_4XX_COUNT,
    applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.HTTP_CODE_ELB_5XX_COUNT,
  ].forEach(metricName => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', Match.objectLike({
      Metrics: [
        {
          Id: 'expr_1',
          Expression: 'ANOMALY_DETECTION_BAND(m0, 8)',
          Label: 'Anomaly Detection Band',
          ReturnData: true,
        },
        {
          Id: 'm0',
          MetricStat: {
            Metric: {
              Namespace: 'AWS/ApplicationELB',
              MetricName: metricName,
              Dimensions: [
                {
                  Name: 'LoadBalancer',
                  Value: {
                    'Fn::GetAtt': [
                      Match.stringLikeRegexp('^ALB.*'),
                      'LoadBalancerFullName',
                    ],
                  },
                },
              ],
            },
            Period: 300,
            Stat: 'Average',
          },
          ReturnData: true,
        },
      ],
      TreatMissingData: 'notBreaching',
    }));
  });
});

const anomalyAlarmCases = [
  {
    metricName: 'TargetResponseTime',
    metric: applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.TARGET_RESPONSE_TIME_ANOMALY,
    method: 'alarmTargetResponseTimeAnomaly',
    config: 'configTargetResponseTimeAnomalyAlarm',
    statistic: 'Average',
    comparisonOperator: 'GreaterThanUpperThreshold',
    evaluationPeriods: 3,
    datapointsToAlarm: 2,
  },
  {
    metricName: 'RequestCount',
    metric: applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics.REQUEST_COUNT_ANOMALY,
    method: 'alarmRequestCountAnomaly',
    config: 'configRequestCountAnomalyAlarm',
    statistic: 'Sum',
    comparisonOperator: 'LessThanLowerOrGreaterThanUpperThreshold',
    evaluationPeriods: 4,
    datapointsToAlarm: 3,
  },
] as const;

const testEnv = { account: '123456789012', region: 'us-east-1' };

test.each(anomalyAlarmCases)('$metricName anomaly defaults monitor the load balancer with the correct statistic', ({
  metricName, method, statistic, comparisonOperator, evaluationPeriods, datapointsToAlarm,
}) => {
  const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
  const alarm = stack.loadBalancer[method]();
  expect(alarm).toBeInstanceOf(cloudwatch.AnomalyDetectionAlarm);

  const template = Template.fromStack(stack);
  template.resourceCountIs('AWS::CloudWatch::Alarm', 1);
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: Match.objectLike({ 'Fn::Join': Match.arrayWith([Match.arrayWith([` - ${metricName}Anomaly`])]) }),
    ComparisonOperator: comparisonOperator,
    EvaluationPeriods: evaluationPeriods,
    DatapointsToAlarm: datapointsToAlarm,
    TreatMissingData: 'missing',
    AlarmActions: Match.absent(),
    OKActions: Match.absent(),
    InsufficientDataActions: Match.absent(),
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 2)' }),
      Match.objectLike({
        MetricStat: {
          Period: 300,
          Stat: statistic,
          Metric: {
            Namespace: 'AWS/ApplicationELB',
            MetricName: metricName,
            Dimensions: [{ Name: 'LoadBalancer', Value: { 'Fn::GetAtt': [Match.stringLikeRegexp('^ALB'), 'LoadBalancerFullName'] } }],
          },
        },
      }),
    ]),
  });
});

test.each(anomalyAlarmCases)('$metricName anomaly convenience method passes custom settings into the metric and alarm', ({
  metricName, method, statistic,
}) => {
  const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
  const topic = new sns.Topic(stack, 'Topic');
  const action = new cloudwatch_actions.SnsAction(topic);
  stack.loadBalancer[method]({
    alarmName: 'CustomAnomalyAlarm',
    alarmDescription: 'Custom anomaly description',
    period: Duration.minutes(2),
    stdDevs: 4,
    evaluationPeriods: 5,
    datapointsToAlarm: 2,
    comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_LOWER_THRESHOLD,
    treatMissingData: cloudwatch.TreatMissingData.IGNORE,
    alarmAction: action,
    okAction: action,
    insufficientDataAction: action,
  });

  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'CustomAnomalyAlarm',
    AlarmDescription: 'Custom anomaly description',
    ComparisonOperator: 'LessThanLowerThreshold',
    EvaluationPeriods: 5,
    DatapointsToAlarm: 2,
    TreatMissingData: 'ignore',
    AlarmActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
    OKActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
    InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^Topic') }],
    Metrics: Match.arrayWith([
      Match.objectLike({ Expression: 'ANOMALY_DETECTION_BAND(m0, 4)' }),
      Match.objectLike({
        MetricStat: Match.objectLike({
          Period: 120,
          Stat: statistic,
          Metric: Match.objectLike({ MetricName: metricName }),
        }),
      }),
    ]),
  });
});

test.each(anomalyAlarmCases)('$metricName anomaly configuration on the Aspect overrides bundle defaults', ({ metricName, config }) => {
  const app = new App();
  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', { env: testEnv });
  const defaultAction = new cloudwatch_actions.SnsAction(new sns.Topic(stack, 'DefaultTopic'));
  const customAction = new cloudwatch_actions.SnsAction(new sns.Topic(stack, 'CustomTopic'));
  Aspects.of(app).add(new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({
    defaultAlarmAction: defaultAction,
    defaultOkAction: defaultAction,
    defaultInsufficientDataAction: defaultAction,
    treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    [config]: {
      alarmName: 'AspectAnomalyAlarm',
      period: Duration.minutes(10),
      stdDevs: 5,
      evaluationPeriods: 6,
      datapointsToAlarm: 4,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_LOWER_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.IGNORE,
      alarmAction: customAction,
      okAction: customAction,
      insufficientDataAction: customAction,
    },
  }));

  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: Match.objectLike({ 'Fn::Join': Match.arrayWith([Match.arrayWith([' - AspectAnomalyAlarm'])]) }),
    ComparisonOperator: 'LessThanLowerThreshold',
    EvaluationPeriods: 6,
    DatapointsToAlarm: 4,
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

test.each(anomalyAlarmCases)('$metricName anomaly alarm can be excluded individually', ({ metricName, metric }) => {
  const app = new App();
  const stack = new ApplicationLoadBalancerStack(app, 'TestStack', { env: testEnv });
  Aspects.of(app).add(new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({ excludeAlarms: [metric] }));
  const template = Template.fromStack(stack);
  template.resourceCountIs('AWS::CloudWatch::Alarm', Object.keys(applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsMetrics).length - 1);
  expect(Object.values(template.findResources('AWS::CloudWatch::Alarm'))
    .filter(resource => matchesAnomalyMetric(resource.Properties, metricName))).toHaveLength(0);
});

test.each(anomalyAlarmCases)('$metricName anomaly alarm inherits default actions and missing-data settings', ({ metricName }) => {
  const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
  const action = new cloudwatch_actions.SnsAction(new sns.Topic(stack, 'DefaultTopic'));
  stack.loadBalancer.applyRecommendedAlarms({
    defaultAlarmAction: action,
    defaultOkAction: action,
    defaultInsufficientDataAction: action,
    treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
  });

  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    TreatMissingData: 'notBreaching',
    AlarmActions: [{ Ref: Match.stringLikeRegexp('^DefaultTopic') }],
    OKActions: [{ Ref: Match.stringLikeRegexp('^DefaultTopic') }],
    InsufficientDataActions: [{ Ref: Match.stringLikeRegexp('^DefaultTopic') }],
    Metrics: Match.arrayWith([
      Match.objectLike({ MetricStat: Match.objectLike({ Metric: Match.objectLike({ MetricName: metricName }) }) }),
    ]),
  });
});

test.each(anomalyAlarmCases)('$metricName anomaly alarm rejects evaluation windows above the applicable limit', ({ method }) => {
  const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
  expect(() => stack.loadBalancer[method]({ period: Duration.minutes(30), evaluationPeriods: 49 })).toThrow('maximum evaluation window');
});

test.each(anomalyAlarmCases)('$metricName anomaly derives its breaching count from a custom evaluation window', ({ method }) => {
  for (const evaluationPeriods of [1, 2, 6]) {
    const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
    stack.loadBalancer[method]({ evaluationPeriods, period: Duration.minutes(1) });
    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationPeriods: evaluationPeriods,
      DatapointsToAlarm: Math.max(1, evaluationPeriods - 1),
      Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Period: 60 }) })]),
    });
  }
});

test.each(anomalyAlarmCases)('$metricName anomaly accepts CloudFormation-backed counts', ({ method }) => {
  for (const explicitBreachingCount of [false, true]) {
    const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
    const evaluationPeriods = new CfnParameter(stack, 'Periods', { type: 'Number' }).valueAsNumber;
    stack.loadBalancer[method]({ evaluationPeriods, datapointsToAlarm: explicitBreachingCount ? 2 : undefined });
    Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
      EvaluationPeriods: { Ref: 'Periods' },
      DatapointsToAlarm: explicitBreachingCount ? 2 : Match.absent(),
    });
  }
});

test.each(anomalyAlarmCases)('$metricName anomaly accepts hourly windows longer than one day', ({ method }) => {
  const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
  stack.loadBalancer[method]({ period: Duration.hours(1), evaluationPeriods: 48 });
  Template.fromStack(stack).hasResourceProperties('AWS::CloudWatch::Alarm', {
    EvaluationPeriods: 48,
    DatapointsToAlarm: 47,
    Metrics: Match.arrayWith([Match.objectLike({ MetricStat: Match.objectLike({ Period: 3600 }) })]),
  });
});

test.each(anomalyAlarmCases)('$metricName anomaly rejects breaching counts greater than the window', ({ method }) => {
  const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
  expect(() => stack.loadBalancer[method]({ evaluationPeriods: 3, datapointsToAlarm: 4 }))
    .toThrow('must not exceed evaluationPeriods');
});

test.each(anomalyAlarmCases)('$metricName anomaly rejects sub-minute and fractional-minute periods', ({ method }) => {
  for (const seconds of [30, 90]) {
    const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
    expect(() => stack.loadBalancer[method]({ period: Duration.seconds(seconds) }))
      .toThrow('must be a whole number of minutes and at least one minute');
  }
});

test.each(anomalyAlarmCases)('$metricName anomaly inherits the bundle policy when its setting is explicitly undefined', ({ config, metricName }) => {
  const stack = new ApplicationLoadBalancerStack(new App(), 'TestStack', { env: testEnv });
  stack.loadBalancer.applyRecommendedAlarms({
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

test.each(anomalyAlarmCases)('$metricName anomaly Aspect prefixes shared custom names with each load balancer name', ({ config, metricName }) => {
  const stack = new Stack(new App(), 'TestStack', { env: testEnv });
  const vpc = new ec2.Vpc(stack, 'Vpc');
  const loadBalancers = ['first', 'second'].map(loadBalancerName =>
    new applicationloadbalancerAlarms.ApplicationLoadBalancer(stack, loadBalancerName, { vpc, loadBalancerName }));
  Aspects.of(stack).add(new applicationloadbalancerAlarms.ApplicationLoadBalancerRecommendedAlarmsAspect({
    [config]: { alarmName: 'SharedAnomaly' },
  }));
  const template = Template.fromStack(stack);
  for (const loadBalancer of loadBalancers) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: stack.resolve(`${loadBalancer.loadBalancerName} - SharedAnomaly`),
      Metrics: Match.arrayWith([
        Match.objectLike({ MetricStat: Match.objectLike({ Metric: Match.objectLike({ MetricName: metricName }) }) }),
      ]),
    });
  }
});
