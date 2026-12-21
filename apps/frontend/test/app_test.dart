import 'dart:convert';

import 'package:architecture_autopsy/app.dart';
import 'package:architecture_autopsy/core/api_status.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// Just enough of the API, keeping the state the screens change.
class FakeApi {
  bool published = false;
  bool expired = false;
  String? rejectLogin;
  final members = <Map<String, dynamic>>[
    {'userId': 'u1', 'email': 'me@example.test', 'role': 'OWNER', 'you': true},
  ];
  final evidence = <Map<String, dynamic>>[];
  final assumptions = <Map<String, dynamic>>[];
  final decisions = <Map<String, dynamic>>[];
  final policies = <Map<String, dynamic>>[];
  final experiments = <Map<String, dynamic>>[];
  final collectorTokens = <Map<String, dynamic>>[];
  bool verificationRequested = false;
  String? resetEmail;
  Map<String, dynamic>? resetBody;
  final replays = <Map<String, dynamic>>[];
  Map<String, dynamic>? scenario;
  Map<String, dynamic>? imported;
  bool slow = false;
  bool cancelled = false;
  Map<String, dynamic>? renamed;
  Map<String, dynamic>? passwordChange;
  final savedReports = <Map<String, dynamic>>[];
  final requests = <String>[];
  Map<String, dynamic> edge = {
    'id': 'e1',
    'sourceNodeId': 'api',
    'targetNodeId': 'db',
    'type': 'SYNC_DEPENDENCY',
    'verificationStatus': 'INFERRED',
    'confidence': {'value': 0.5, 'reason': 'depends_on is startup order'},
  };

  Object? _reply(String method, String path, Map<String, dynamic> body) {
    final version = {
      'id': 'v1',
      'status': published ? 'PUBLISHED' : 'DRAFT',
      'number': published ? 1 : null,
      'changeSummary': 'Imported from compose.yaml',
    };
    switch ('$method $path') {
      case 'POST /auth/login':
        return {'token': 't'};
      case 'GET /projects/p1/overview':
        return {
          'name': 'Payments',
          'recentActivity': [
            {'what': 'Published version 1', 'at': '2026-12-20T00:00:00.000Z'},
          ],
          'latestVersion': {
            'status': 'DRAFT',
            'components': 2,
            'relationships': 1,
            'unconfirmed': 1,
          },
          'lastInvestigation': null,
        };
      case 'GET /projects/p1/reports':
        return [
          {
            'kind': 'DECISION',
            'title': 'Keep one database',
            'createdAt': '2026-12-20T00:00:00.000Z',
            'path': '/decisions/d1/report',
          },
        ];
      case 'PATCH /projects/p1':
        renamed = body;
        return {};
      case 'GET /alerts':
        return [
          {
            'projectId': 'p1',
            'projectName': 'Payments',
            'statement': 'Traffic stays low',
            'reviewDate': '2026-01-01',
          },
        ];
      case 'GET /workspaces/w1/activity':
        return [
          {
            'action': 'project.create',
            'actor': 'a@example.test',
            'createdAt': '2026-12-20T10:00:00.000Z',
          },
        ];
      case 'GET /projects/p1/saved-reports':
        return savedReports;
      case 'POST /projects/p1/saved-reports':
        savedReports.add({
          'id': 'sr1',
          'fileName': 'decision.md',
          'createdAt': '2026-12-20T00:00:00.000Z',
          ...body,
        });
        return savedReports.last;
      case 'GET /decisions/d1/report':
        return {'fileName': 'decision.md', 'markdown': '# Decision report'};
      case 'GET /reports/sr1':
        return {'intact': true, 'sha256': 'abc', 'markdown': '# Saved text'};
      case 'GET /recent-investigations':
        return [
          {
            'id': 'i1',
            'versionId': 'v1',
            'versionNumber': 1,
            'projectName': 'Payments',
            'createdAt': '2026-12-20T00:00:00.000Z',
            'findings': 2,
          },
        ];
      case 'PATCH /workspaces/w1':
        renamed = body;
        return {};
      case 'GET /versions/v1/drift':
        return {
          'baselineVersionId': 'v0',
          'baselineNumber': 1,
          'added': [
            {'label': 'cache', 'kind': 'COMPONENT'},
          ],
          'removed': [],
          'changed': [
            {
              'label': 'api',
              'kind': 'COMPONENT',
              'changes': [
                {'field': 'environment', 'before': 'prod', 'after': 'stage'},
              ],
            },
          ],
          'ambiguous': [],
          'inSync': false,
        };
      case 'GET /versions/v1/availability':
        return [
          {
            'nodeId': 'api',
            'name': 'payments',
            'availability': 0.98901,
            'downtimeMinutesPerMonth': 475.2,
            'undeclared': ['ledger-db'],
            'bound': 'UPPER_BOUND',
            'counted': 2,
          },
        ];
      case 'GET /auth/me':
        return {'email': 'a@example.test', 'emailVerified': false};
      case 'POST /auth/email-verification/request':
        verificationRequested = true;
        return {};
      case 'POST /auth/password-reset/request':
        resetEmail = body['email'] as String;
        return {};
      case 'POST /auth/password-reset/confirm':
        resetBody = body;
        return {};
      case 'POST /auth/password':
        passwordChange = body;
        return null;
      case 'GET /workspaces':
        return [
          {'id': 'w1', 'name': 'Team', 'role': 'OWNER'},
        ];
      case 'GET /workspaces/w1/members':
        return members;
      case 'POST /workspaces/w1/members':
        members.add({'userId': 'u2', ...body, 'you': false});
        return members.last;
      case 'POST /projects':
        return {'id': 'p1'};
      case 'GET /projects':
        return [
          {'id': 'p1', 'name': 'Payments'},
        ];
      case 'GET /projects/p1/versions':
        return [version];
      case 'POST /projects/p1/imports':
        imported = body;
        return {'versionId': 'v1'};
      case 'GET /projects/p1/imports':
        return [];
      case 'GET /versions/v1/graph':
        return {
          'version': version,
          'nodes': [
            for (final (id, name) in [('api', 'payments'), ('db', 'ledger-db')])
              {
                'id': id,
                'name': name,
                'type': 'CONTAINER',
                'criticality': 'MEDIUM',
                if (id == 'db') 'properties': {'region': 'eu-west'},
              },
          ],
          'edges': [edge],
        };
      case 'PATCH /versions/v1/edges/e1':
        edge = {...edge, ...body}..remove('confidence');
        return edge;
      case 'GET /versions/v1/impact':
        return {
          'impacted': [
            {
              'nodeId': 'api',
              'effect': 'UNAVAILABLE',
              'pathNodeIds': ['db', 'api'],
              'pathEdgeIds': ['e1'],
              'weakestStatus': 'DECLARED',
            },
          ],
        };
      case 'GET /versions/v1/scenarios':
        return [];
      case 'POST /versions/v1/scenarios':
        scenario = body;
        return {'id': 's1'};
      case 'POST /scenarios/s1/simulations':
        return {
          'id': 'r1',
          'scenarioId': 's1',
          'result': {
            'label': 'SIMULATED',
            'failure': 'Outage of ledger-db',
            'names': {'api': 'payments', 'db': 'ledger-db'},
            'changes': ['Add a standby for ledger-db'],
            'assumptions': ['A standby takes over.'],
            'limitations': ['A model, not a measurement.'],
            'baseline': {
              'failedNodeIds': ['db'],
              'affected': [
                {
                  'nodeId': 'api',
                  'outcome': 'UNAVAILABLE',
                  'pathNodeIds': ['db', 'api'],
                  'pathEdgeIds': ['e1'],
                },
              ],
            },
            'scenario': {'failedNodeIds': <String>[], 'affected': <Object>[]},
            'comparison': {
              'noLongerAffected': ['api'],
              'newlyAffected': <String>[],
              'findingsResolved': [
                {'title': 'Potential single point of failure: ledger-db'},
              ],
              'findingsAdded': <Object>[],
              'findingsChanged': <Object>[],
            },
          },
        };
      case 'GET /simulations/r1/report':
        return {'markdown': '# Scenario'};
      case 'GET /projects/p1/assumptions':
        return assumptions;
      case 'POST /versions/v1/assumptions':
        assumptions.add({
          'id': 'a1',
          'status': 'OPEN',
          'elementLabels': ['payments → ledger-db'],
          ...body,
        });
        return assumptions.last;
      case 'PATCH /assumptions/a1':
        return assumptions.single..addAll(body);
      case 'GET /projects/p1/evidence':
        return evidence;
      case 'GET /projects/p1/decisions':
        return decisions;
      case 'POST /projects/p1/decisions':
        decisions.add({'id': 'd1', 'status': 'PROPOSED', ...body});
        return decisions.last;
      case 'GET /experiments/status':
        return {'enabled': true};
      case 'GET /projects/p1/experiments':
        return experiments;
      case 'POST /versions/v1/experiments':
        experiments.add({
          'id': 'x1',
          'status': 'DRAFT',
          'template': body['template'],
          'selfApproved': false,
          'result': null,
          'errorCode': null,
          'plan': {
            'source': {'name': 'api'},
            'target': {'name': 'db'},
            'steps': ['Start a stand-in for db.'],
            'prediction': 'UNAVAILABLE',
          },
        });
        return experiments.last;
      case 'POST /experiments/x1/approve':
        experiments.single['status'] = 'QUEUED';
        return experiments.single;
      case 'GET /projects/p1/collector-tokens':
        return collectorTokens;
      case 'POST /projects/p1/collector-tokens':
        collectorTokens.add({
          'id': 'c1',
          'label': body['label'],
          'lastUsedAt': null,
          'revokedAt': null,
        });
        return {...collectorTokens.last, 'token': 'aac_secret-value'};
      case 'DELETE /projects/p1/collector-tokens/c1':
        collectorTokens.single['revokedAt'] = 'now';
        return {};
      case 'GET /projects/p1/policies':
        return policies;
      case 'POST /projects/p1/policies':
        policies.add({'id': 'r1', ...body});
        return policies.last;
      case 'DELETE /projects/p1/policies/r1':
        policies.clear();
        return {};
      case 'GET /decisions/d1/replay':
        return {
          'baselineVersion': 1,
          'currentVersion': 2,
          'concerns': ['Component removed: db'],
          'changes': <String>[],
        };
      case 'GET /decisions/d1/replays':
        return replays;
      case 'POST /decisions/d1/replays':
        replays.add({...body, 'createdAt': '2026-12-20T00:00:00.000Z'});
        return replays.last;
      case 'PATCH /decisions/d1':
        return decisions.single..addAll(body);
      case 'GET /versions/v1/evidence':
        return evidence;
      case 'POST /versions/v1/evidence':
        evidence.add({
          'id': 'ev1',
          'createdAt': '2020-01-01T00:00:00.000Z',
          ...body,
        });
        return evidence.last;
      case 'GET /investigations/i1/report':
        return {'fileName': 'r.md', 'markdown': '# Investigation report'};
      case 'POST /versions/v1/publish':
        published = true;
        return version;
      case 'GET /versions/v1/investigations':
        return [];
      case 'POST /versions/v1/investigation-jobs':
        return slow
            ? {'id': 'j1', 'status': 'QUEUED'}
            : {'id': 'j1', 'status': 'SUCCEEDED', 'resultId': 'i1'};
      case 'GET /jobs/j1':
        return {'id': 'j1', 'status': cancelled ? 'CANCELLED' : 'RUNNING'};
      case 'POST /jobs/j1/cancel':
        cancelled = true;
        return {'id': 'j1', 'status': 'CANCELLED'};
      case 'GET /ai/status':
        return {'enabled': true, 'model': 'test-model'};
      case 'POST /investigations/i1/explanations':
        return {'answer': 'One point of failure.', 'model': 'test-model'};
      case 'POST /versions/v1/trace-evidence':
        return {
          'recorded': 1,
          'alreadyRecorded': 0,
          'unmodelled': [
            {'from': 'api', 'to': 'mailer', 'calls': 2},
          ],
        };
      case 'GET /investigations/i1/findings':
        return [
          {
            'key': 'AA-SPOF-001:db',
            'ruleId': 'AA-SPOF-001',
            'ruleVersion': 1,
            'severity': 'HIGH',
            'severityRationale': 'A high-criticality component is involved.',
            'title': 'Potential single point of failure: ledger-db',
            'summary': 'If ledger-db fails, payments may become unavailable.',
            'confidence': {'value': 0.7, 'reason': 'Declared link.'},
            'edgeIds': ['e1'],
            'evidence': [
              {'edgeId': 'e1', 'verificationStatus': 'DECLARED'},
            ],
            'paths': [
              {
                'nodeId': 'api',
                'effect': 'UNAVAILABLE',
                'pathNodeIds': ['db', 'api'],
                'pathEdgeIds': ['e1'],
                'weakestStatus': 'DECLARED',
              },
            ],
            'nodeIds': ['db', 'api'],
            'assumptions': ['No fallback exists unless modelled.'],
            'limitations': <String>[],
            'recommendations': <String>[],
          },
        ];
    }
    return null;
  }

  Future<http.Response> handle(http.Request request) async {
    final path = request.url.path.replaceFirst('/api/v1', '');
    if (path == '/health/ready') return http.Response('{}', 200);
    requests.add('${request.method} $path');
    if (path == '/auth/login' && rejectLogin != null) {
      return http.Response(jsonEncode({'message': rejectLogin}), 401);
    }
    if (expired) return http.Response('{"message":"Sign in first"}', 401);
    final body = request.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(request.body) as Map<String, dynamic>;
    final reply = _reply(request.method, path, body);
    return reply == null
        ? http.Response('{"message":"Not found"}', 404)
        : http.Response(
            jsonEncode(reply),
            200,
            headers: {'content-type': 'application/json'},
          );
  }
}

Future<FakeApi> start(WidgetTester tester) async {
  tester.view.physicalSize = const Size(1200, 1600);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final api = FakeApi();
  await tester.pumpWidget(
    ProviderScope(
      overrides: [httpClientProvider.overrideWithValue(MockClient(api.handle))],
      child: const AutopsyApp(),
    ),
  );
  await tester.pumpAndSettle();
  return api;
}

Future<void> tap(WidgetTester tester, String text) async {
  await tester.tap(find.text(text));
  await tester.pumpAndSettle();
}

Future<void> signIn(WidgetTester tester) async {
  await tester.enterText(find.byType(TextFormField).first, 'a@example.test');
  await tester.enterText(find.byType(TextFormField).last, 'x');
  await tap(tester, 'Sign in');
}

void main() {
  testWidgets('validates sign-in and shows why it was refused', (tester) async {
    final api = await start(tester);
    expect(find.text('API ready'), findsOneWidget);
    await tap(tester, 'Sign in');
    expect(find.text('Enter your email'), findsOneWidget);
    expect(api.requests, isEmpty);

    api.rejectLogin = 'Wrong email or password';
    await signIn(tester);
    expect(find.text('Wrong email or password'), findsOneWidget);
  });

  testWidgets('reviews a draft, publishes, investigates and explains', (
    tester,
  ) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Draft');
    expect(find.textContaining('Inferred'), findsOneWidget);

    await tap(tester, 'Confirm');
    expect(api.edge['verificationStatus'], 'DECLARED');
    expect(find.text('Confirm'), findsNothing);

    await tap(tester, 'Publish');
    await tap(tester, 'Run investigation');
    await tap(tester, 'Potential single point of failure: ledger-db');
    expect(find.textContaining('analysis confidence 70%'), findsOneWidget);
    expect(find.text('payments: may be unavailable'), findsOneWidget);
    expect(find.textContaining('payments → ledger-db'), findsOneWidget);

    await tester.ensureVisible(find.text('Explain in plain words'));
    await tap(tester, 'Explain in plain words');
    expect(find.text('One point of failure.'), findsOneWidget);
    expect(find.textContaining('may be wrong'), findsOneWidget);
    await tester.ensureVisible(find.text('Show on graph'));
    await tester.pumpAndSettle();

    await tap(tester, 'Show on graph');
    expect(find.text('Failure origin'), findsOneWidget);
    await tap(tester, 'Clear');
    expect(find.text('Failure origin'), findsNothing);
  });

  testWidgets('shows the graph and traces a failure from a component', (
    tester,
  ) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    await tap(tester, 'View graph');
    await tap(tester, 'ledger-db');
    expect(find.textContaining('Linked from: payments'), findsOneWidget);

    await tap(tester, 'Trace failure');
    expect(find.text('If ledger-db fails: 1 may be affected'), findsOneWidget);
    expect(find.text('Failure origin'), findsOneWidget);
    await tester.tap(find.byTooltip('Zoom in'));
    await tester.tap(find.byTooltip('Fit to view'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  testWidgets('zooms by the same step when already zoomed out', (tester) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    // Narrow enough that fitting the graph means zooming out.
    tester.view.physicalSize = const Size(400, 800);
    await tap(tester, 'View graph');

    double scale() => tester
        .widget<InteractiveViewer>(find.byType(InteractiveViewer))
        .transformationController!
        .value
        .getMaxScaleOnAxis();
    final fitted = scale();
    expect(fitted, lessThan(0.8));
    await tester.tap(find.byTooltip('Zoom in'));
    await tester.pumpAndSettle();
    expect(scale(), closeTo(fitted * 1.25, 0.001));
  });

  testWidgets('builds a scenario and compares it with the baseline', (
    tester,
  ) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    await tap(tester, 'What-if scenarios');

    await tap(tester, 'Save and simulate');
    expect(find.text('Name the scenario.'), findsOneWidget);
    expect(api.scenario, isNull);

    await tester.enterText(find.byType(TextField).first, 'Standby database');
    await tap(tester, 'To');
    await tester.tap(find.text('ledger-db').last);
    await tester.pumpAndSettle();
    await tap(tester, 'Add change');
    await tester.tap(find.widgetWithText(FilterChip, 'ledger-db'));
    await tester.pumpAndSettle();
    await tap(tester, 'Save and simulate');

    expect(api.scenario, {
      'name': 'Standby database',
      'changes': [
        {'op': 'ADD_STANDBY', 'nodeId': 'db'},
      ],
      'failure': {
        'type': 'OUTAGE',
        'nodeIds': ['db'],
      },
    });
    expect(find.text('SIMULATED: Outage of ledger-db'), findsOneWidget);
    expect(find.text('Baseline: 1 affected'), findsOneWidget);
    expect(find.text('Scenario: 0 affected'), findsOneWidget);
    await tap(tester, 'Baseline on graph');
    expect(find.text('Failure origin'), findsOneWidget);
  });

  testWidgets('records evidence, then verifies the relationship', (
    tester,
  ) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Draft');
    await tester.tap(find.byTooltip('Evidence for payments → ledger-db'));
    await tester.pumpAndSettle();
    expect(find.text('Nothing recorded yet.'), findsOneWidget);
    expect(find.text('Mark as verified'), findsNothing);

    await tap(tester, 'Record');
    expect(find.text('Say what the evidence shows.'), findsOneWidget);
    await tester.enterText(
      find.widgetWithText(TextField, 'What it shows'),
      'Seen in the connection settings',
    );
    await tap(tester, 'Record');
    expect(api.evidence.single, containsPair('stance', 'SUPPORTS'));
    expect(api.evidence.single, isNot(contains('source')));

    await tap(tester, 'Mark as verified');
    expect(api.edge['verificationStatus'], 'VERIFIED');
  });

  testWidgets('records an assumption and closes it', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Draft');
    await tester.tap(find.byTooltip('Evidence for payments → ledger-db'));
    await tester.pumpAndSettle();

    await tap(tester, 'Add assumption');
    expect(api.assumptions, isEmpty);
    for (final (label, text) in [
      ('What is assumed', 'Failover is quick'),
      ('Why it is believed', 'Vendor claim'),
      ('Owner', 'Platform team'),
    ]) {
      await tester.enterText(find.widgetWithText(TextField, label), text);
    }
    await tap(tester, 'Add assumption');
    expect(api.assumptions.single, containsPair('elementIds', ['e1']));
    expect(
      api.assumptions.single['reviewDate'],
      matches(RegExp(r'^\d{4}-\d\d-\d\d$')),
    );

    await tap(tester, 'Confirmed');
    expect(api.assumptions.single['status'], 'CONFIRMED');
    expect(find.text('Reopen'), findsOneWidget);
  });

  testWidgets('records a decision, then accepts it', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Decisions');
    await tap(tester, 'Record a decision');

    await tap(tester, 'Record decision');
    expect(api.decisions, isEmpty);
    for (final label in [
      'Title',
      'Context',
      'Decision',
      'Consequences',
      'Review when',
    ]) {
      await tester.enterText(find.widgetWithText(TextField, label), label);
    }
    await tap(tester, 'Record decision');
    expect(api.decisions.single, containsPair('title', 'Title'));

    await tap(tester, 'Accept');
    expect(api.decisions.single['status'], 'ACCEPTED');
  });

  testWidgets('summarises a project, lists reports and renames it', (
    tester,
  ) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    expect(find.textContaining('2 components'), findsOneWidget);
    expect(find.text('Not investigated yet.'), findsOneWidget);

    await tap(tester, 'Reports');
    expect(find.text('Keep one database'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Project settings'));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Name'), 'Billing');
    await tap(tester, 'Save');
    expect(api.renamed, containsPair('name', 'Billing'));
  });

  testWidgets('shows a running investigation and cancels it', (tester) async {
    final api = await start(tester);
    api
      ..published = true
      ..slow = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    await tester.tap(find.text('Run investigation'));
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Investigation: running'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(find.textContaining('Investigation:'), findsNothing);
  });

  testWidgets('adds a project policy and retires it', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Policies');
    await tap(tester, 'Add a policy');
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Name'),
      'No direct database use',
    );
    await tap(tester, 'Add');
    expect(api.policies.single['rule'], {
      'kind': 'FORBIDDEN_DEPENDENCY',
      'fromType': 'FRONTEND',
      'toType': 'DATABASE',
    });
    expect(
      find.text('High · Frontend must not depend on Database'),
      findsOneWidget,
    );
    await tester.tap(find.byTooltip('Retire this policy'));
    await tester.pumpAndSettle();
    expect(find.text('No policies yet.'), findsOneWidget);
  });

  testWidgets('resets a forgotten password with a mailed code', (tester) async {
    final api = await start(tester);
    await tester.enterText(find.byType(TextFormField).first, 'a@example.test');
    await tap(tester, 'Forgot your password?');
    await tap(tester, 'Send a code');
    expect(api.resetEmail, 'a@example.test');
    await tester.enterText(find.widgetWithText(TextField, 'Code'), 'the-code');
    await tester.enterText(
      find.widgetWithText(TextField, 'New password (12 or more characters)'),
      'a-new-long-passphrase',
    );
    await tap(tester, 'Change password');
    expect(api.resetBody, {
      'code': 'the-code',
      'newPassword': 'a-new-long-passphrase',
    });
    expect(find.textContaining('Password changed'), findsOneWidget);
  });

  testWidgets('asks for an email confirmation code', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Account');
    expect(find.text('a@example.test is not confirmed yet.'), findsOneWidget);
    await tap(tester, 'Send a confirmation code');
    expect(api.verificationRequested, isTrue);
    expect(find.text('Confirm'), findsOneWidget);
  });

  testWidgets('fails a whole region in a scenario', (tester) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    await tap(tester, 'What-if scenarios');
    await tester.enterText(find.byType(TextField).first, 'Region lost');
    await tap(tester, 'Whole region: eu-west');
    await tap(tester, 'Save and simulate');
    expect(api.scenario!['failure'], {
      'type': 'OUTAGE',
      'nodeIds': ['db'],
    });
  });

  testWidgets('shows an availability estimate with its caveat', (tester) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    await tap(tester, 'Availability estimate');
    expect(find.text('payments: at most 98.901%'), findsOneWidget);
    expect(find.textContaining('about 7.9 hours'), findsOneWidget);
    expect(find.textContaining('No figure for: ledger-db'), findsOneWidget);
    expect(find.textContaining('not a measurement'), findsOneWidget);
  });

  testWidgets('shows drift from the published version', (tester) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    await tap(tester, 'Drift from published');
    expect(find.text('New in this reading (1)'), findsOneWidget);
    expect(find.text('cache'), findsOneWidget);
    expect(find.text('Changed (1)'), findsOneWidget);
    expect(find.textContaining('environment: prod → stage'), findsOneWidget);
  });

  testWidgets('plans an experiment and approves it', (tester) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Experiments');
    expect(find.text('No experiments yet.'), findsOneWidget);
    expect(find.textContaining('not your software'), findsOneWidget);

    await tap(tester, 'Plan an experiment');
    await tester.tap(find.text('Dependency'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('payments → ledger-db').last);
    await tester.pumpAndSettle();
    await tap(tester, 'Plan');
    expect(api.experiments.single['template'], 'STOP_DEPENDENCY');
    expect(find.text('Start a stand-in for db.'), findsNothing);
    expect(find.textContaining('Start a stand-in for db.'), findsOneWidget);
    expect(find.text('The model predicts: Unavailable.'), findsOneWidget);

    await tap(tester, 'Approve');
    expect(api.experiments.single['status'], 'QUEUED');
  });

  testWidgets('makes a collector token, shows it once, and revokes it', (
    tester,
  ) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Trace collector');
    expect(find.text('No tokens yet.'), findsOneWidget);

    await tap(tester, 'New token');
    await tester.enterText(find.byType(TextField), 'checkout');
    await tap(tester, 'Create');
    expect(find.text('aac_secret-value'), findsOneWidget);
    await tap(tester, 'Done');
    expect(find.text('aac_secret-value'), findsNothing);
    expect(find.text('Not used yet'), findsOneWidget);

    await tap(tester, 'Revoke');
    await tester.tap(find.widgetWithText(FilledButton, 'Revoke'));
    await tester.pumpAndSettle();
    expect(api.collectorTokens.single['revokedAt'], 'now');
    expect(find.text('Revoked'), findsOneWidget);
  });

  testWidgets('reviews a decision again', (tester) async {
    final api = await start(tester);
    api.decisions.add({
      'id': 'd1',
      'title': 'Keep one database',
      'decision': 'One database.',
      'reviewCondition': 'Traffic doubles',
      'status': 'ACCEPTED',
    });
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Decisions');
    await tap(tester, 'Review again');
    expect(find.text('• Component removed: db'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'Capacity changed');
    await tap(tester, 'Revisit it');
    expect(api.replays.single['verdict'], 'REVISIT');
    expect(find.text('Capacity changed'), findsOneWidget);
  });

  testWidgets('records evidence from a trace', (tester) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    await tap(tester, 'Add trace evidence');
    await tester.enterText(find.byType(TextField), '{}');
    await tap(tester, 'Record evidence');
    expect(
      find.text('New evidence records: 1. Already recorded: 0.'),
      findsOneWidget,
    );
    expect(find.text('• api → mailer (calls: 2)'), findsOneWidget);
  });

  testWidgets('changes the password and renames the workspace', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Account');
    Finder field(String label) => find.widgetWithText(TextField, label);
    await tester.enterText(field('Current password'), 'old');
    await tester.enterText(field('New password'), 'long-enough-secret');
    await tap(tester, 'Change password');
    expect(api.passwordChange?['newPassword'], 'long-enough-secret');
    await tester.enterText(field('Workspace name'), 'Platform');
    await tester.ensureVisible(find.text('Rename'));
    await tap(tester, 'Rename');
    expect(api.renamed, {'name': 'Platform'});
  });

  testWidgets('shows overdue assumptions and workspace activity', (
    tester,
  ) async {
    await start(tester);
    await signIn(tester);
    expect(find.text('Traffic stays low'), findsOneWidget);
    await tap(tester, 'Account');
    await tester.ensureVisible(find.text('Workspace activity'));
    await tap(tester, 'Workspace activity');
    expect(find.text('project create'), findsOneWidget);
    expect(find.text('a@example.test · 2026-12-20 10:00'), findsOneWidget);
  });

  testWidgets('previews a report and saves a copy', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Reports');
    await tap(tester, 'Preview');
    expect(find.text('# Decision report'), findsOneWidget);
    await tap(tester, 'Save a copy');
    expect(api.savedReports.single['targetId'], 'd1');
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('decision.md'));
    await tap(tester, 'decision.md');
    expect(find.textContaining('Unchanged since'), findsOneWidget);
    expect(find.text('# Saved text'), findsOneWidget);
  });

  testWidgets('shows recent activity on a project', (tester) async {
    await start(tester);
    await signIn(tester);
    await tap(tester, 'Payments');
    expect(find.text('2026-12-20  Published version 1'), findsOneWidget);
  });

  testWidgets('lists all evidence with its age', (tester) async {
    final api = await start(tester);
    api.evidence.add({
      'id': 'old',
      'elementId': 'gone',
      'kind': 'REVIEW',
      'stance': 'SUPPORTS',
      'summary': 'Reviewed long ago',
      'createdAt': '2020-01-01T00:00:00.000Z',
    });
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Evidence');
    expect(find.text('Reviewed long ago'), findsOneWidget);
    expect(find.textContaining('check it still holds'), findsOneWidget);
    expect(find.textContaining('Not in the newest version'), findsOneWidget);
  });

  testWidgets('shows recent runs and makes a sample project', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    expect(find.text('Payments, version 1'), findsOneWidget);
    await tap(tester, 'Try a sample project');
    expect(api.imported?['fileName'], 'sample-compose.yaml');
  });

  testWidgets('adds a member to the workspace', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    await tap(tester, 'Members');
    expect(find.text('me@example.test'), findsOneWidget);
    await tester.enterText(
      find.widgetWithText(TextField, 'Email of an existing account'),
      'new@example.test',
    );
    await tap(tester, 'Add');
    expect(find.text('new@example.test'), findsOneWidget);
    expect(api.members.last['role'], 'EDITOR');
  });

  testWidgets('imports the Kubernetes sample', (tester) async {
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Import a file');
    await tap(tester, 'Kubernetes');
    await tap(tester, 'Use the sample');
    expect(
      find.text('Or paste the text (sample-kubernetes.yaml)'),
      findsOneWidget,
    );
    await tap(tester, 'Import as draft');
    expect(api.imported, containsPair('format', 'KUBERNETES'));
    expect(api.imported!['content'], contains('kind: Deployment'));
  });

  testWidgets('copies the investigation report', (tester) async {
    final copied = <String>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') {
          copied.add((call.arguments as Map)['text'] as String);
        }
        return null;
      },
    );
    final api = await start(tester);
    api.published = true;
    await signIn(tester);
    await tap(tester, 'Payments');
    await tap(tester, 'Version 1');
    await tap(tester, 'Run investigation');
    await tap(tester, 'Copy report');
    expect(copied, ['# Investigation report']);
    expect(find.text('Download report'), findsOneWidget);
  });

  testWidgets('returns to sign-in when the session ends', (tester) async {
    final api = await start(tester);
    await signIn(tester);
    api.expired = true;
    await tap(tester, 'Payments');
    expect(find.text('Sign in'), findsOneWidget);
  });
}
