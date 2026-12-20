import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import 'edge_painter.dart';
import 'graph_layout.dart';

/// What to pick out on the graph. Everything else is faded.
class GraphHighlight {
  const GraphHighlight({
    required this.title,
    required this.nodeIds,
    required this.edgeIds,
    this.originId,
  });

  /// From the paths a finding or an impact query returned.
  factory GraphHighlight.paths(
    String title,
    List<dynamic> paths, {
    String? originId,
    Iterable<dynamic> nodeIds = const [],
    Iterable<dynamic> edgeIds = const [],
  }) => GraphHighlight(
    title: title,
    originId: originId,
    nodeIds: {
      ?originId,
      ...nodeIds.cast<String>(),
      for (final p in paths) ...(p['pathNodeIds'] as List).cast<String>(),
    },
    edgeIds: {
      ...edgeIds.cast<String>(),
      for (final p in paths) ...(p['pathEdgeIds'] as List).cast<String>(),
    },
  );

  final String title;
  final String? originId;
  final Set<String> nodeIds;
  final Set<String> edgeIds;
}

const _icons = {
  'APPLICATION': Icons.apps,
  'FRONTEND': Icons.web,
  'BACKEND': Icons.dns_outlined,
  'MICROSERVICE': Icons.widgets_outlined,
  'DATABASE': Icons.storage,
  'CACHE': Icons.bolt,
  'MESSAGE_QUEUE': Icons.queue,
  'EVENT_BUS': Icons.hub_outlined,
  'CONTAINER': Icons.inventory_2_outlined,
  'CLUSTER': Icons.lan_outlined,
  'SERVER': Icons.computer,
  'GATEWAY': Icons.router_outlined,
  'LOAD_BALANCER': Icons.alt_route,
  'DNS': Icons.public,
  'FIREWALL': Icons.security,
  'SERVICE_ACCOUNT': Icons.badge_outlined,
  'IDENTITY_PROVIDER': Icons.fingerprint,
  'SECRET_STORE': Icons.key,
  'EXTERNAL_API': Icons.cloud_outlined,
  'PAYMENT_PROVIDER': Icons.payments_outlined,
};

class GraphScreen extends ConsumerStatefulWidget {
  const GraphScreen({super.key, required this.versionId, this.highlight});

  final String versionId;
  final GraphHighlight? highlight;

  @override
  ConsumerState<GraphScreen> createState() => _GraphScreenState();
}

class _GraphScreenState extends ConsumerState<GraphScreen> {
  final _view = TransformationController();
  late GraphHighlight? _highlight = widget.highlight;
  String? _selected;
  Size? _fitted;
  Object? _laidOut;
  late GraphLayout _layout;

  String get _base => '/versions/${widget.versionId}';

  @override
  void dispose() {
    _view.dispose();
    super.dispose();
  }

  void _fit(Size viewport) {
    final graph = _layout.size;
    final scale = min(
      1.0,
      min(viewport.width / graph.width, viewport.height / graph.height),
    );
    _view.value = Matrix4.identity()
      ..translateByDouble(
        (viewport.width - graph.width * scale) / 2,
        (viewport.height - graph.height * scale) / 2,
        0,
        1,
      )
      ..scaleByDouble(scale, scale, 1, 1);
  }

  void _zoom(double factor, Size viewport) {
    final centre = viewport.center(Offset.zero);
    final scene = _view.toScene(centre);
    final scale = (_view.value.getMaxScaleOnAxis() * factor).clamp(0.1, 2.5);
    _view.value = Matrix4.identity()
      ..translateByDouble(
        centre.dx - scene.dx * scale,
        centre.dy - scene.dy * scale,
        0,
        1,
      )
      ..scaleByDouble(scale, scale, 1, 1);
  }

  Future<void> _trace(Map<String, dynamic> node) async {
    final api = ref.read(apiProvider);
    await attempt(context, () async {
      final impact = await api.get('$_base/impact?nodeId=${node['id']}');
      final paths = impact['impacted'] as List;
      if (!mounted) return;
      setState(
        () => _highlight = GraphHighlight.paths(
          paths.isEmpty
              ? 'Nothing is modelled as affected if ${node['name']} fails'
              : 'If ${node['name']} fails: ${paths.length} may be affected',
          paths,
          originId: node['id'] as String,
        ),
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final path = '$_base/graph';
    return Scaffold(
      appBar: AppBar(title: const Text('Architecture graph')),
      body: AsyncView(
        value: ref.watch(getProvider(path)),
        onRetry: () => ref.invalidate(getProvider(path)),
        builder: (data) => _body(data as Map<String, dynamic>),
      ),
    );
  }

  Widget _body(Map<String, dynamic> graph) {
    final nodes = (graph['nodes'] as List).cast<Map<String, dynamic>>();
    final edges = (graph['edges'] as List).cast<Map<String, dynamic>>();
    if (nodes.isEmpty) {
      return const Center(child: Text('This version has no components.'));
    }
    if (!identical(_laidOut, graph)) {
      _laidOut = graph;
      final sorted = [...nodes]
        ..sort((a, b) => (a['name'] as String).compareTo(b['name'] as String));
      _layout = layoutGraph(
        [for (final n in sorted) n['id'] as String],
        [
          for (final e in edges)
            (e['sourceNodeId'] as String, e['targetNodeId'] as String),
        ],
      );
    }
    final published = graph['version']['status'] == 'PUBLISHED';
    final colors = Theme.of(context).colorScheme;
    final selected = nodes.where((n) => n['id'] == _selected).firstOrNull;

    return Column(
      children: [
        if (_highlight case final highlight?)
          Material(
            color: colors.secondaryContainer,
            child: ListTile(
              dense: true,
              title: Text(highlight.title),
              subtitle: const Text('Modelled result, not a live test.'),
              trailing: TextButton(
                onPressed: () => setState(() => _highlight = null),
                child: const Text('Clear'),
              ),
            ),
          ),
        Expanded(
          child: LayoutBuilder(
            builder: (context, constraints) {
              final viewport = constraints.biggest;
              if (_fitted == null) {
                _fitted = viewport;
                _fit(viewport);
              }
              return Stack(
                children: [
                  InteractiveViewer(
                    transformationController: _view,
                    constrained: false,
                    boundaryMargin: const EdgeInsets.all(600),
                    minScale: 0.1,
                    maxScale: 2.5,
                    child: SizedBox.fromSize(
                      size: _layout.size,
                      child: Stack(
                        children: [
                          Positioned.fill(
                            child: CustomPaint(
                              painter: EdgePainter(
                                edges: edges,
                                positions: _layout.positions,
                                highlighted: _highlight?.edgeIds,
                                colors: colors,
                                labelAll: edges.length <= 30,
                              ),
                            ),
                          ),
                          for (final node in nodes) _node(node),
                        ],
                      ),
                    ),
                  ),
                  Positioned(
                    right: 12,
                    top: 12,
                    child: Card(
                      child: Column(
                        children: [
                          IconButton(
                            tooltip: 'Zoom in',
                            icon: const Icon(Icons.add),
                            onPressed: () => _zoom(1.25, viewport),
                          ),
                          IconButton(
                            tooltip: 'Zoom out',
                            icon: const Icon(Icons.remove),
                            onPressed: () => _zoom(0.8, viewport),
                          ),
                          IconButton(
                            tooltip: 'Fit to view',
                            icon: const Icon(Icons.fit_screen),
                            onPressed: () => _fit(viewport),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
        if (selected != null)
          _details(selected, nodes, edges, published)
        else
          const Padding(
            padding: EdgeInsets.all(8),
            child: Text(
              'Arrows point to what a component needs. Dashed links are not '
              'confirmed. Select a component for details.',
              textAlign: TextAlign.center,
            ),
          ),
      ],
    );
  }

  Widget _node(Map<String, dynamic> node) {
    final id = node['id'] as String;
    final colors = Theme.of(context).colorScheme;
    final highlight = _highlight;
    final on = highlight?.nodeIds.contains(id) ?? false;
    final origin = highlight?.originId == id;
    final selected = _selected == id;
    final at = _layout.positions[id]!;

    return Positioned(
      left: at.dx,
      top: at.dy,
      width: nodeSize.width,
      height: nodeSize.height,
      child: Opacity(
        opacity: highlight != null && !on ? 0.35 : 1,
        child: Material(
          color: origin
              ? colors.errorContainer
              : on
              ? colors.primaryContainer
              : colors.surfaceContainerHigh,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
            side: BorderSide(
              color: selected || origin || on
                  ? colors.primary
                  : colors.outlineVariant,
              width: selected || origin ? 3 : 1,
            ),
          ),
          child: InkWell(
            onTap: () => setState(() => _selected = selected ? null : id),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Row(
                children: [
                  Icon(_icons[node['type']] ?? Icons.category_outlined),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          node['name'] as String,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        Text(
                          origin
                              ? 'Failure origin'
                              : node['criticality'] == 'MEDIUM'
                              ? words(node['type'])
                              : '${words(node['type'])} · '
                                    '${words(node['criticality'])}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 11),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _details(
    Map<String, dynamic> node,
    List<Map<String, dynamic>> nodes,
    List<Map<String, dynamic>> edges,
    bool published,
  ) {
    final names = {for (final n in nodes) n['id']: n['name'] as String};
    String linked(String mine, String other) {
      final found = [
        for (final e in edges)
          if (e[mine] == node['id'])
            '${names[e[other]]} (${words(e['type']).toLowerCase()})',
      ];
      return found.isEmpty ? 'nothing' : found.join(', ');
    }

    return Material(
      elevation: 3,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 160),
        child: SingleChildScrollView(
          child: ListTile(
            title: Text(
              '${node['name']} · ${words(node['type'])} · '
              'criticality ${words(node['criticality']).toLowerCase()}',
            ),
            subtitle: Text(
              'Links to: ${linked('sourceNodeId', 'targetNodeId')}\n'
              'Linked from: ${linked('targetNodeId', 'sourceNodeId')}',
            ),
            trailing: published
                ? OutlinedButton(
                    onPressed: () => _trace(node),
                    child: const Text('Trace failure'),
                  )
                : null,
          ),
        ),
      ),
    );
  }
}
