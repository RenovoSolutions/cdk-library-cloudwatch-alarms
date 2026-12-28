# cdk-library-cloudwatch-alarms

WIP - Library to provide constructs, aspects, and construct extensions to more
easily set up alarms for AWS resources in CDK code based on AWS recommended
alarms list. This project is still in early development so YMMV.

## Usage

This library is flexible in its approach and there are multiple paths to
configuring alarms depending on how you'd like to work with the recommended
alarms.

## Feature Availability

Intended feature list as of Aug 2024

- [x] Aspects to apply recommended alarms to a wide scope such as a whole CDK
  app
  - [x] Ability to exclude specific alarms
  - [x] Ability to define a default set of alarm actions
  - [x] Ability to modify the configuration of each alarm type
  - [ ] Ability to exclude specific resources
- [x] Constructs to ease alarm configuration for individual resources at a
  granular scope
  - [x] Constructs for each available alarm according to the coverage table
  - [x] Constructs for applying all recommended alarms to a specific resource
  - [x] Ability to exclude specific alarms from the all recommended alarms
        construct
- [x] Extended versions of resource constructs with alarm helper methods

## Resource Coverage

If it's not shown it hasn't been worked on.

| Service | Status | Notes |
| --- | --- | --- |
| S3 | - [x] 4xxErrors<br>- [x] 5xxErrors<br>- [ ] OperationsFailedReplication | Replication errors are difficult to set up in CDK at the moment due to rule properties being IResolvables and replication rules not being available on the L2 Bucket construct |
| SQS | - [x] ApproximateAgeOfOldestMessage<br>- [x] ApproximateNumberOfMessagesVisible (anomaly detection)<br>- [x] ApproximateNumberOfMessagesNotVisible<br>- [x] ApproximateNumberOfMessagesVisible<br>- [x] NumberOfMessagesSent | - Static alarms other than `NumberOfMessagesSent` require a user-defined threshold.<br>- The Aspect only assigns DLQs of other SQS queues, lambda functions, and SNS topics the `ApproximateNumberOfMessagesVisible` alarm with a default threshold of 1, unless `dlqsGetFullRecommendedAlarms` is `true`, in which case they get the same alarms as other queues. DLQs that belong to a resource which isn't in the same scope as the Aspect is added to, won't be detected as DLQs and they will be treated as normal queues. |
| SNS | - [x] NumberOfMessagesPublished<br>- [x] NumberOfMessagesPublished (anomaly detection)<br>- [x] NumberOfNotificationsDelivered (anomaly detection)<br>- [x] NumberOfNotificationsDelivered<br>- [x] NumberOfNotificationsFailed<br>- [x] NumberOfNotificationsFilteredOut-InvalidAttributes<br>- [x] NumberOfNotificationsFilteredOut-InvalidMessageBody<br>- [x] NumberOfNotificationsRedrivenToDlq<br>- [x] NumberOfNotificationsFailedToRedriveToDlq<br>- [ ] SMSMonthToDateSpentUSD<br>- [ ] SMSSuccessRate | Some alarms require a threshold to be defined. SMS alarms are not implememented. |
| EventBridge rules | - [x] FailedInvocations<br>- [x] InvocationsSentToDlq<br>- [x] ThrottledRules<br>- [x] IngestionToInvocationSuccessLatency<br>- [x] SuccessfulInvocationRate<br>- [x] TriggeredRules (anomaly detection)<br>- [x] IngestionToInvocationSuccessLatency (anomaly detection) | Uses the `AWS/Events` rule metrics on default and classic custom event buses. Fixed latency and success-rate alarms require thresholds. Anomaly alarms are included unless excluded. |
| EventBridge Scheduler | - [x] TargetErrorThrottledCount<br>- [x] InvocationThrottleCount<br>- [x] InvocationDroppedCount<br>- [x] InvocationsFailedToBeSentToDeadLetterCount<br>- [x] InvocationAttemptCount (anomaly detection) | Uses `AWS/Scheduler` metrics per schedule group, not per schedule. Static alarms follow AWS recommended thresholds and evaluation windows. The invocation-volume anomaly alarm is included unless excluded. |
| Lambda | - [ ] ClaimedAccountConcurrency<br>- [x] Errors<br>- [x] Throttles<br>- [x] Duration<br>- [x] Duration (anomaly detection)<br>- [x] ConcurrentExecutions<br>- [x] Invocations (anomaly detection) | ClaimedAccountConcurrency is account wide and one time so not covered by this library at this time. `Duration` (anomaly) coexists with the static `Duration` alarm. `Invocations` (anomaly) has no static counterpart in this library; it detects unexpected drops (e.g. a disabled trigger) or spikes (e.g. a retry storm) in invocation volume, catching partial drops in the average invocation rate, not a complete outage — Lambda publishes no `Invocations` data at zero traffic, so a full stop reads as missing data; pair it with a canary or an upstream trigger alarm to catch zero invocations. `Errors` and `Throttles` do not have anomaly variants: both are defect/event counters that should sit near zero, so a self-calibrating band risks quietly absorbing a creeping error or throttle rate instead of catching it. |
| RDS | **For database & cluster instances**<br>- [x] CPUUtilization<br>- [x] DatabaseConnections<br>- [x] FreeableMemory<br>- [x] FreeLocalStorage<br>- [x] FreeStorageSpace<br>- [x] ReadLatency<br>- [x] ReadLatency (anomaly detection)<br>- [x] WriteLatency<br>- [x] WriteLatency (anomaly detection)<br>- [x] DBLoad<br><br>**For clusters**<br>- [x] AuroraVolumeBytesLeftTotal<br>- [x] AuroraBinlogReplicaLag<br>- [x] VolumeBytesUsed (anomaly detection) | Some alarms require a `threshold` to be defined. `AuroraVolumeBytesLeftTotal` and `AuroraBinlogReplicaLag` alarms are created only for Aurora MySQL clusters. `VolumeBytesUsed` is an anomaly detection alarm that flags abnormal growth of the cluster volume on both Aurora MySQL and PostgreSQL; it is not part of the AWS recommended alarms list but is included because static-threshold alarms cannot detect runaway storage growth on automatically-scaling Aurora volumes. |
| ECS | - [x] CPUUtilization<br>- [x] MemoryUtilization<br>- [x] EphemeralStorageUtilized<br>- [x] RunningTaskCount | The alarms are applied to `FargateService` constructs only. `EphemeralStorageUtilized` requires a `threshold` to be defined. |
| EFS | - [x] PercentIOLimit<br>- [x] BurstCreditBalance | The alarms are applied to `FileSystem` constructs. |
| ApiGateway | - [x] 4XXError<br>- [x] 4XXErrorRate<br>- [x] 5XXError<br>- [x] 5XXErrorRate<br>- [x] Latency<br>- [x] Latency (anomaly detection)<br>- [x] Count (anomaly detection)<br>- [x] IntegrationLatency (anomaly detection) | The alarms are applied to `RestApi` constructs only. Alarms are automatically created using the `ApiName` and `Stage` dimensions. To create Latency alarms using the `Resource` and `Method` dimensions, the corresponding properties must be explicitly specified. Anomaly detection alarms complement the static alarms: `Latency` (anomaly) coexists with the static `Latency` alarm; `Count` (anomaly) detects unexpected traffic drops; `IntegrationLatency` (anomaly) detects backend latency drift. The `Count` anomaly alarm detects partial drops in the average request rate, not a complete outage — API Gateway publishes no `Count` data at zero traffic, so a full outage reads as missing data; pair it with a static `Count` alarm or a canary to catch zero traffic. `4XXErrorRate` and `5XXErrorRate` monitor the same `4XXError`/`5XXError` metrics as their counterparts but with statistic `Average`, which CloudWatch documents as the fraction of requests in that error class (0.0–1.0) rather than an absolute count; unlike `4XXError`/`5XXError`, they are opt-in on the recommended-alarms construct/aspect and are only created when their config is supplied, since there is no sensible default fraction threshold. |
| CloudFront | - [x] 5xxErrorRate<br>- [x] OriginLatency<br>- [x] OriginLatency (anomaly detection)<br>- [x] Requests (anomaly detection)<br>- [x] FunctionValidationErrors<br>- [x] FunctionExecutionErrors<br>- [x] FunctionThrottles | The alarms are applied to `Distribution` constructs only. The static `5xxErrorRate` and `OriginLatency` alarms require a `threshold` to be defined. To create `Function` level alarms using the `FunctionName` dimension, the corresponding properties must be explicitly specified. |
| Cloud WAN | - [x] PacketDropCountNoRoute<br>- [x] PacketDropCountBlackhole | Attachment alarms use `AWS/Network Manager` (with a space) with `CoreNetwork` and `Attachment` dimensions, whose values are the bare IDs (`core-network-...`, `attachment-...`). Both require a `threshold`. No Aspect is provided: create the alarms and their actions in the Region where Cloud WAN publishes metrics (`us-west-2` for commercial Regions), and pass IDs of resources in another Region as literal strings. |
| DynamoDB | **Mandatory alarms**<br>- [x] ReadThrottleEvents<br>- [x] SystemErrors<br>- [x] WriteThrottleEvents<br><br>**Replication alarms (optional)**<br>- [x] AgeOfOldestUnreplicatedRecord<br>- [x] FailedToReplicateRecordCount<br>- [x] ThrottledPutRecordCount | The Aspect supports owned `Table` and `TableV2` constructs. Individual alarms and the bundle accept `ITable`, including imported tables. All the mandatory alarms require a `threshold` to be defined.<br>Replication alarms are created only if the corresponding configuration is specified. Each replication alarm has a default `DelegatedOperation` dimension value:<br>- AgeOfOldestUnreplicatedRecord: `StreamRecords`<br>- FailedToReplicateRecordCount: `StreamRecords`<br>- ThrottledPutRecordCount: `PutItem` |
| EC2 | <br>- [x] CPUUtilization<br>- [x] StatusCheckFailed<br><br> | The alarms are applied to `Instance` constructs. |
| NAT gateway | - [x] ErrorPortAllocation<br>- [x] PacketsDropCount (drop percentage, opt-in) | Uses `AWS/NATGateway` metrics with the `NatGatewayId` dimension. The Aspect applies to zonal `CfnNatGateway` resources and warns when skipping regional gateways or gateways without a subnet. Individual alarms and the bundle accept `INatGatewayRef`, including imported NAT gateways. |
| AutoScaling | <br>- [x] GroupInServiceCapacity<br><br> | The alarms are applied to `AutoScalingGroup` constructs. The alarm requires a `threshold` to be defined and the `AutoScalingGroup` should have this metric explicitly enabled. |
| ElastiCache | <br>- [x] DatabaseMemoryUsagePercentage<br>- [x] EngineCPUUtilization<br>- [x] ReplicationLag<br> | The alarms are applied to `CfnCacheCluster` and `CfnReplicationGroup` constructs. `DatabaseMemoryUsagePercentage` and `ReplicationLag` require a `threshold` to be defined. |
| PrivateLink | **Endpoints**<br>- [x] PacketsDropped<br><br>**Endpoint Services**<br>- [x] RstPacketsSent<br> | The alarms are applied to `InterfaceVpcEndpoint` and `VpcEndpointService` constructs. Because these objects do not expose the attributes required by alarms, they cannot be implemented using the `Aspect`. In all cases, the `threshold` must be defined. |
| VPN | <br>- [x] TunnelState<br><br> | The alarms are applied to `CfnVPNConnection` constructs. |
| ELBv2 | **For ApplicationLoadBalancer**<br>- [x] RejectedConnectionCount<br>- [x] HTTPCode_ELB_4XX_Count<br>- [x] HTTPCode_ELB_5XX_Count<br>- [x] HTTPCode_Target_5XX_Count<br>- [x] TargetResponseTime (anomaly detection)<br>- [x] RequestCount (anomaly detection)<br><br>**For ApplicationTargetGroup**<br>- [x] HealthyHostCount<br>- [x] UnHealthyHostCount<br><br>**For NetworkLoadBalancer**<br>- [x] TCP_ELB_Reset_Count<br>- [x] TCP_Target_Reset_Count<br><br>**For NetworkTargetGroup**<br>- [x] HealthyHostCount<br>- [x] UnHealthyHostCount | - For target groups, `HealthyHostCount` alarm triggers when count falls below threshold (default: 1) and `UnHealthyHostCount` alarm triggers when count exceeds threshold (default: 0). For load balancers, fixed-count alarms trigger when count exceeds threshold (default: 0).<br>- The `HTTPCode_ELB_4XX_Count` and `HTTPCode_ELB_5XX_Count` alarms are defined as anomaly detection alarms instead of flat counts, because there is normally a constant background of such errors. |
| DMS | **For ReplicationInstances**<br>- [x] CPUUtilization<br>- [x] FreeableMemory<br>- [x] FreeStorageSpace<br>- [x] WriteIOPS<br>- [x] SwapUsage<br><br>**For Replication Tasks**<br>- [x] CDCLatencySource<br>- [x] CDCLatencyTarget | The alarms are applied to `CfnReplicationInstance` and `CfnReplicationTask` constructs. Extended versions `ReplicationInstance` and `ReplicationTask` are also available with alarm helper methods.<br><br>**Replication Instance Notes:**<br>- `FreeableMemory` and `FreeStorageSpace` alarms require a `threshold` to be defined.<br>- `SwapUsage` alarm uses anomaly detection with a fixed 5-minute period (as required by AWS CloudWatch) to detect high swap usage that may indicate memory pressure or performance issues. By default, it triggers when swap usage exceeds the upper threshold of the anomaly detection band, but the `comparisonOperator` can be configured to detect other patterns.<br><br>**Replication Task Notes:**<br>- Alarms are created and validated based on the `migrationType` of the ReplicationTask. CDC-related alarms can only be created for `cdc` or `full-load-and-cdc` migration types.<br>- CDC latency alarms (`CDCLatencySource` and `CDCLatencyTarget`) default to detecting high latency issues (threshold: 300 seconds, comparison: GREATER_THAN_THRESHOLD) which can indicate replication lag or database performance problems.<br>- The `CDCLatencySource` alarm monitors the gap between the last event captured from the source endpoint and current system time, while `CDCLatencyTarget` monitors the gap between a change committed to the source and the same change committed to the target. |

The ALB bundle and Aspect include `TargetResponseTimeAnomaly` and
`RequestCountAnomaly` unless excluded with `excludeAlarms`. These also have
individual constructs and methods on the extended `ApplicationLoadBalancer`.
`TargetResponseTime` uses `Average` in seconds and detects increases above the
expected band; it monitors baseline drift rather than a tail-latency SLA.
`RequestCount` uses `Average` and compares against both anomaly-band limits.
Missing metrics do not represent zero traffic, so use a canary for independent
outage detection. Both default to five-minute
periods and CDK's band width of two standard deviations. Latency requires two of
three breaching periods; request
volume requires three of four. Periods, timing, band width, comparison operators,
missing-data treatment, and actions are configurable. Per-alarm actions and
missing-data settings override the bundle defaults. These metrics have no static
alarm counterpart in this library. Breaching counts default independently of
`evaluationPeriods`; configure both values when changing the evaluation window.
Bundles and Aspects prefix custom names with the load balancer name to
distinguish the same metric across resources; use different custom names for
different metrics on one resource. Individual alarms use the exact supplied name.
The recommended bundle
adds two alarms per load balancer, increasing monitoring cost and potential
notification volume.

The latency and traffic defaults follow the library's existing anomaly patterns.
[AWS recommends M less than N](https://aws.amazon.com/blogs/mt/elevating-your-aws-observability-unlocking-the-power-of-amazon-cloudwatch-alarms/)
to accommodate delayed metric publication. The five-minute periods smooth
short-lived changes; their nominal windows are 15 minutes for latency and 20 for
traffic, so these are baseline-drift alarms. Tune the band width against normal
variation and known incidents before relying on their sensitivity in production.

The RDS instance bundle and both the instance and Aurora Aspects also include
`ReadLatencyAnomaly` and `WriteLatencyAnomaly`, unless excluded. Aurora receives
one pair per writer/reader instance, using `DBInstanceIdentifier`. These use
`Average` over the reported latency samples in seconds to detect baseline drift;
the existing static latency alarms continue to enforce absolute thresholds. Each
new alarm defaults to two of three five-minute periods above a band of two
standard deviations. Timing, band width, comparison operators, missing-data
treatment, and all three actions can be configured per alarm, overriding bundle
defaults. Individual constructs accept an instance or its identifier; an explicit
identifier takes precedence when both are provided. The extended
`DatabaseInstance` exposes `alarmReadLatencyAnomaly()` and
`alarmWriteLatencyAnomaly()` methods. The breaching count defaults to two
independently of `evaluationPeriods`. These alarms preserve bundle missing-data
settings when an individual setting is `undefined`. Bundles and Aspects prefix
custom alarm names with the instance identifier, including each Aurora writer and
reader; individual alarms use the
exact name supplied. This adds two alarms per database instance. The static
latency alarms monitor `p90` against absolute thresholds using five consecutive
one-minute periods; the new `Average` anomalies complement them by monitoring
baseline drift over a nominal 15-minute window.

The CloudFront bundle and Aspect enable `OriginLatencyAnomaly` only when
`configOriginLatencyAnomalyAlarm` is supplied (use `{}` for defaults).
`excludeAlarms` takes precedence over this configuration.
It uses `p90` first-byte latency in milliseconds, with two of three five-minute
periods above a band of two standard deviations. Enable
`publishAdditionalMetrics: true` in the distribution configuration and create the
alarm in `us-east-1`; its metric includes `DistributionId` and `Region: Global`.
The distribution helper is `alarmOriginLatencyAnomaly()`. Per-alarm settings can
override the period, band width, evaluation counts, comparison, missing-data
policy, and all three actions. CloudWatch evaluates low-sample percentiles by
default; set `evaluateLowSampleCountPercentile: 'ignore'` to retain the alarm state
until enough samples exist. Missing origin samples use `MISSING` by default and
do not indicate zero latency. The existing static `OriginLatency` alarm remains
available for an absolute latency limit. Enabling additional metrics and adding
one alarm per distribution increases monitoring cost. Custom bundle and Aspect
names are prefixed with the distribution ID; individual alarms use the exact name.

CloudFront also offers `RequestsAnomaly`, enabled in bundles and Aspects with
`configRequestsAnomalyAlarm: {}` or individually with `alarmRequestsAnomaly()`.
It uses `Average` over reported request samples, following the library's anomaly
counter convention; AWS documents `Sum` for the total request count. Three of
four five-minute periods must fall outside a band of two standard deviations.
Both spikes and drops are detected by default; the comparison operator is
configurable. The alarm requires a `us-east-1` stack and `DistributionId` plus
`Region: Global` dimensions, but does not require additional metrics. Missing
samples use `MISSING`, so it does not replace an independent availability check.
Timing, band width, evaluation counts, actions, missing-data handling, and names
are configurable. Bundle and Aspect custom names are prefixed with the
distribution ID; individual names are used exactly. Each enabled anomaly adds
one alarm and its monitoring cost.

The SNS bundle and Aspect include `NumberOfMessagesPublishedAnomaly` by default.
`NumberOfNotificationsDeliveredAnomaly` is opt-in: supply
`configNumberOfNotificationsDeliveredAnomalyAlarm: {}` to enable it with
defaults. `excludeAlarms` takes precedence over that configuration. These
complement the existing static volume, failure, and DLQ alarms. They use
`Average`, following the library's anomaly-counter convention, with three of
four five-minute periods outside a band of two standard deviations. Select the
lower-band comparison for drops only. All timing, comparison, band-width,
missing-data, and action settings can be overridden per alarm. The topic helpers
are `alarmNumberOfMessagesPublishedAnomaly()` and
`alarmNumberOfNotificationsDeliveredAnomaly()`. Exclude either with the
corresponding `NUMBER_OF_MESSAGES_PUBLISHED_ANOMALY` or
`NUMBER_OF_NOTIFICATIONS_DELIVERED_ANOMALY` enum entry. Use these alarms only
where traffic has a useful baseline; idle topics, long missing-data gaps, and
unpredictable batches are not reliable outage signals. Missing data defaults to
`MISSING` and is not converted to zero. Bundles add one anomaly alarm per topic,
plus a second when delivery monitoring is enabled, with additional monitoring
cost and possible notifications. Custom bundle and Aspect names are prefixed
with the topic name; individual alarms use the exact name. Use different custom
names for different metrics on the same topic.

The SQS bundle and Aspect include `ApproximateNumberOfMessagesVisibleAnomaly`
alongside the existing static queue-depth and message-age alarms. It uses
`Average` queue depth, with three of four five-minute periods above a band of two
standard deviations. Queue depth is a gauge, so samples are not summed across
the period. Use `alarmApproximateNumberOfMessagesVisibleAnomaly()` for an
individual alarm, or exclude it using
`SqsRecommendedAlarmsMetrics.APPROXIMATE_NUMBER_OF_MESSAGES_VISIBLE_ANOMALY`.
Timing, band width, comparison, missing-data handling, and all three actions can
be overridden per alarm. Missing data defaults to `MISSING`, not zero backlog.
Normally empty queues, rare activity, and unpredictable batches can produce an
unhelpful baseline; retain absolute backlog and processing-time limits.
The Aspect's default DLQ handling still creates only the static visible-message
alarm. Setting `dlqsGetFullRecommendedAlarms: true` explicitly opts DLQs into the
full bundle, including this anomaly alarm unless excluded. One additional alarm
per normal queue increases monitoring cost and possible notifications. Custom
bundle and Aspect names are prefixed with the queue name; individual alarms use
the exact name.

Invalid evaluation windows are reported as CDK error annotations on the alarm
instead of throwing during construction. The exported `validateTotalAlarmPeriod`
helper now takes the alarm construct as its third argument instead of an alarm
name.

### Aspects

Below is an example of configuring the Lambda aspect. You must configure
non-defaults for alarms which is most cases is only a `threshold`. Since the
aspect is applied at the `app` level it applies to both the `TestStack` and
`TestStack2` lambda functions and will create all available recommended alarms
for those functions. See references for additional details on Aspects which
can be applied to the app, stack, or individual constructs depending on your
use case.

```typescript
import { App, Stack, Aspects, aws_lambda as lambda } from 'aws-cdk-lib';
import * as recommendedalarms from '@renovosolutions/cdk-library-cloudwatch-alarms';

const app = new App();
const stack = new Stack(app, 'TestStack', {
  env: {
    account: '123456789012',
    region: 'us-east-1',
  },
});

const stack2 = new Stack(app, 'TestStack2', {
  env: {
    account: '123456789012',
    region: 'us-east-1',
  },
});

const appAspects = Aspects.of(app);

appAspects.add(
  new recommendedalarms.LambdaRecommendedAlarmsAspect({
    configDurationAlarm: {
      threshold: 15,
    },
    configErrorsAlarm: {
      threshold: 1,
    },
    configThrottlesAlarm: {
      threshold: 0,
    },
  }),
);

new lambda.Function(stack, 'Lambda', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromInline('exports.handler = async (event) => { console.log(event); }'),
});

new lambda.Function(stack2, 'Lambda2', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromInline('exports.handler = async (event) => { console.log(event); }'),
});
```

### Recommended Alarm Constructs

You can also apply alarms to a specific resource using the recommended alarm
construct for a given resource type. For example if you have an S3 Bucket you
might do something like below. None of the S3 alarms require configuration so
no config props are needed in this case:

```typescript
import { App, Stack, Aspects, aws_s3 as s3 } from 'aws-cdk-lib';
import * as recommendedalarms from '@renovosolutions/cdk-library-cloudwatch-alarms';

const app = new App();
const stack = new Stack(app, 'TestStack', {
  env: {
    account: '123456789012',
    region: 'us-east-1',
  },
});

const bucket = new s3.Bucket(stack, 'Bucket', {});

new recommendedalarms.S3RecommendedAlarms(stack, 'RecommendedAlarms', {
  bucket,
});
```

### Individual Constructs

You can also apply specific alarms from their individual constructs:

```typescript
import { App, Stack, Aspects, aws_s3 as s3 } from 'aws-cdk-lib';
import * as recommendedalarms from '@renovosolutions/cdk-library-cloudwatch-alarms';

const app = new App();
const stack = new Stack(app, 'TestStack', {
  env: {
    account: '123456789012',
    region: 'us-east-1',
  },
});

const bucket = new s3.Bucket(stack, 'Bucket', {});

new recommendedalarms.S3Bucket5xxErrorsAlarm(stack, 'RecommendedAlarms', {
  bucket,
  threshold: 0.10,
});
```

### Construct Extensions

You can use extended versions of the constructs you are familiar with to
expose helper methods for alarms if you'd like to keep alarms more tightly
coupled to specific resources.

```typescript
import { App, Stack, Aspects, aws_s3 as s3 } from 'aws-cdk-lib';
import * as recommendedalarms from '@renovosolutions/cdk-library-cloudwatch-alarms';

const app = new App();
const stack = new Stack(app, 'TestStack', {
  env: {
    account: '123456789012',
    region: 'us-east-1',
  },
});

  const bucket = new recommendedalarms.Bucket(stack, 'Bucket', {});

  bucket.applyRecommendedAlarms();
```

### Alarm Actions

You can apply alarm actions using the default actions on an aspect or all
recommended alarms construct or you can apply individual alarm actions for
helper methods of individual constructs. See below where default actions are
set but an override is set for a specific alarm for the alarm action to use a
different SNS topic.

```typescript
import { App, Stack, Aspects, aws_lambda as lambda } from 'aws-cdk-lib';
import * as recommendedalarms from '@renovosolutions/cdk-library-cloudwatch-alarms';

const app = new App();
const stack = new Stack(app, 'TestStack', {
  env: {
    account: '123456789012',
    region: 'us-east-1',
  },
});

const stack2 = new Stack(app, 'TestStack2', {
  env: {
    account: '123456789012',
    region: 'us-east-1',
  },
});

const alarmTopic = new sns.Topic(stack, 'Topic');
const topicAction =  new cloudwatch_actions.SnsAction(alarmTopic)

const alarmTopic2 = new sns.Topic(stack, 'Topic');
const topicAction2 =  new cloudwatch_actions.SnsAction(alarmTopic2)

const appAspects = Aspects.of(app);

appAspects.add(
  new recommendedalarms.LambdaRecommendedAlarmsAspect({
    defaultAlarmAction: topicAction,
    defaultOkAction: topicAction,
    defaultInsufficientDataAction: topicAction,
    configDurationAlarm: {
      threshold: 15,
      alarmAction: topicAction2,
    },
    configErrorsAlarm: {
      threshold: 1,
    },
    configThrottlesAlarm: {
      threshold: 0,
    },

  }),
);

new lambda.Function(stack, 'Lambda', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromInline('exports.handler = async (event) => { console.log(event); }'),
});

new lambda.Function(stack2, 'Lambda2', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromInline('exports.handler = async (event) => { console.log(event); }'),
});
```

### Exclusions

You can exclude specific alarms or specific resources. Alarms use the
available metrics enums and resources use the string used for a resources id.
For example below Lambda1 will not have alarms created and there will be no
alarm for the Duration metric for either lambda function.

```typescript
import { App, Stack, Aspects, aws_lambda as lambda } from 'aws-cdk-lib';
import * as recommendedalarms from '@renovosolutions/cdk-library-cloudwatch-alarms';

const app = new App();
const stack = new Stack(app, 'TestStack', {
  env: {
    account: '123456789012', // not a real account
    region: 'us-east-1',
  },
});

const appAspects = Aspects.of(app);

appAspects.add(
  new recommendedalarms.LambdaRecommendedAlarmsAspect({
    excludeResources: ['Lambda1'],
    excludeAlarms: [recommendedalarms.LambdaRecommendedAlarmsMetrics.DURATION],
    configDurationAlarm: {
      threshold: 15,
    },
    configErrorsAlarm: {
      threshold: 1,
    },
    configThrottlesAlarm: {
      threshold: 0,
    },
  }),
);

new lambda.Function(stack, 'Lambda1', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromInline('exports.handler = async (event) => { console.log(event); }'),
});

new lambda.Function(stack, 'Lambda2', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromInline('exports.handler = async (event) => { console.log(event); }'),
});
```

## RDS read-replica lag availability

`RdsReadReplicaLagUnavailableAlarm` is an opt-in alarm for sustained
`ReplicaLag < 0`.
It uses `Maximum` and defaults to negative readings for 90% of a rolling
two-hour window.
See [AWS read-replication monitoring](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ReadRepl.Monitoring.html).

## EventBridge alarms

Rule alarms use `AWS/Events` for default and classic custom event buses, following
the [EventBridge delivery-monitoring guidance][eventbridge-monitoring]. Rule alarm
timing defaults are one breaching one-minute period for permanent delivery failures
and DLQ deliveries: even one undelivered event needs investigation. Throttling,
latency, and success-rate alarms default to two of three one-minute periods to
filter transient conditions. These timings are not prescribed by AWS; thresholds
and timings are configurable. `AWS/EventsV2` is not covered.
Scheduler's four static alarms use the AWS
[recommended settings][recommended-alarms],
narrowed from account-wide metrics to a schedule group, including an imported `default`
group. You can exclude `InvocationDroppedCount` when all schedules have
monitored DLQs.

The rule bundle creates failure, DLQ, throttling, and anomaly alarms by default.
Scheduler bundles also include their anomaly alarm. Use `excludeAlarms` to disable
individual alarms; optional anomaly configuration overrides their defaults. Fixed
latency and success-rate alarms require thresholds. Creating an extended resource
alone adds no alarms.

```typescript
const rule = new recommendedalarms.Rule(stack, 'Rule', {
  eventPattern: { source: ['example.orders'] },
});
rule.applyRecommendedAlarms({
  configIngestionToInvocationSuccessLatencyAlarm: { threshold: 5000 },
  configSuccessfulInvocationRateAlarm: { threshold: 0.99 },
});

const group = new recommendedalarms.ScheduleGroup(stack, 'Schedules');
group.applyRecommendedAlarms();
```

Owned rules and resolved imported rule ARNs infer their event bus. For an imported
custom-bus rule with an unresolved ARN, pass its `eventBus` to the individual alarm
or bundle. Alarm names include the custom-bus path to distinguish equal rule names.

```typescript
const imported = events.Rule.fromEventRuleArn(stack, 'ImportedRule', ruleArn);
new recommendedalarms.EventBridgeRuleFailedInvocationsAlarm(stack, 'DeliveryFailures', {
  rule: imported,
  eventBus: events.EventBus.fromEventBusName(stack, 'ImportedBus', 'orders'),
});
```

Anomaly alarms use five-minute metrics. Missing datapoints do not count as zero
traffic, so these alarms do not guarantee detection of a complete traffic stop.

[eventbridge-monitoring]: https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-monitoring-events-best-practices.html
[recommended-alarms]: https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Best_Practice_Recommended_Alarms_AWS_Services.html

## References

- [AWS Recommended Alarms](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Best_Practice_Recommended_Alarms_AWS_Services.html)
- [Aspects and the AWS CDK](https://docs.aws.amazon.com/cdk/v2/guide/aspects.html)
