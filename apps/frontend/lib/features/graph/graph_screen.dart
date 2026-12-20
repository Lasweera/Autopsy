import 'dart:math';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';
import 'edge_painter.dart';
import 'editor_dialogs.dart';
import 'graph_layout.dart';
import 'history.dart';
import 'minimap.dart';
import 'node_panel.dart';
import 'palette.dart';
import 'search_dialog.dart';
import 'zones.dart';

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

/// Above this the drawing is left out of the screen-reader tree.
const _mostSpoken = 150;

/// The canvas. A published version is viewed; a draft is edited, with each
/// change saved as it is made.
class GraphScreen extends ConsumerStatefulWidget {
  const GraphScreen({super.key, required this.versionId, this.highlight});

  final String versionId;
  final GraphHighlight? highlight;

  @override
  ConsumerState<GraphScreen> createState() => _GraphScreenState();
}

class _GraphScreenState extends ConsumerState<GraphScreen> {
  final _view = TransformationController();
  final _history = History();
  final _canvas = GlobalKey();
  final Set<String> _hidden = {};
  bool _palette = false;
  late GraphHighlight? _highlight = widget.highlight;

  /// Top-left corners. Replaced, never mutated, so the painter sees changes.
  Map<String, Offset> _positions = {};
  Object? _placed;
  Size _viewport = Size.zero;
  String? _selected;
  String? _connectFrom;
  Offset? _dragStart;
  bool _fitted = false;
  bool _busy = false;
  List<Json> _nodes = [];
  List<Json> _edges = [];

  String get _base => '/versions/${widget.versionId}';
  String get _graphPath => '$_base/graph';
  String get _layoutPath => '$_base/layout';
  String get _checkPath => '$_base/diagnostics';
  ApiClient get _api => ref.read(apiProvider);

  @override
  void dispose() {
    _view.dispose();
    super.dispose();
  }

  /// Keeps what is already placed; new components take their saved place, or
  /// else the one the automatic layout gives them.
  void _place(Json graph, Json saved) {
    if (identical(_placed, graph)) return;
    _placed = graph;
    _nodes = (graph['nodes'] as List).cast<Json>();
    _edges = (graph['edges'] as List).cast<Json>();
    final auto = _arranged();
    _positions = {
      for (final n in _nodes)
        n['id'] as String:
            _positions[n['id']] ??
            switch (saved[n['id']]) {
              {'x': final num x, 'y': final num y} => Offset(
                x.toDouble(),
                y.toDouble(),
              ),
              _ => auto[n['id']]!,
            },
    };
  }

  Map<String, Offset> _arranged() {
    final sorted = [..._nodes]
      ..sort((a, b) => (a['name'] as String).compareTo(b['name'] as String));
    return layoutGraph(
      [for (final n in sorted) n['id'] as String],
      [
        for (final e in _edges)
          (e['sourceNodeId'] as String, e['targetNodeId'] as String),
      ],
    ).positions;
  }

  Rect get _content =>
      _positions.values
          .map((p) => p & nodeSize)
          .fold<Rect?>(null, (all, r) => all?.expandToInclude(r) ?? r)
          ?.inflate(40) ??
      Offset.zero & const Size(600, 400);

  void _show(double scale, Offset scene, Offset at) =>
      _view.value = Matrix4.identity()
        ..translateByDouble(
          at.dx - scene.dx * scale,
          at.dy - scene.dy * scale,
          0,
          1,
        )
        // Depth too: getMaxScaleOnAxis reads 1 from it whenever zoomed out.
        ..scaleByDouble(scale, scale, scale, 1);

  void _fit() {
    final content = _content;
    final scale = min(
      1.0,
      min(_viewport.width / content.width, _viewport.height / content.height),
    );
    _show(scale, content.center, _viewport.center(Offset.zero));
  }

  void _zoom(double factor) {
    final centre = _viewport.center(Offset.zero);
    final scale = (_view.value.getMaxScaleOnAxis() * factor).clamp(0.1, 2.5);
    _show(scale, _view.toScene(centre), centre);
  }

  Future<void> _trace(Json node) => attempt(context, () async {
    final impact = await _api.get('$_base/impact?nodeId=${node['id']}');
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

  // Editing. Every change goes through _perform, one at a time.

  Future<void> _perform(Future<void> Function() action) async {
    if (_busy) return;
    setState(() => _busy = true);
    final ok = await attempt(context, action);
    if (!mounted) return;
    // After a refusal the history may no longer match what is stored.
    if (!ok) _history.clear();
    ref.invalidate(getProvider(_graphPath));
    ref.invalidate(getProvider(_checkPath));
    setState(() => _busy = false);
  }

  Future<void> _edit(EditStep step) => _perform(() => _history.run(step));
  Future<void> _undo() => _perform(_history.undo);
  Future<void> _redo() => _perform(_history.redo);

  Future<void> _moveTo(Map<String, Offset> positions) async {
    setState(() => _positions = {..._positions, ...positions});
    await _api.put(_layoutPath, {
      'positions': {
        for (final MapEntry(:key, :value) in _positions.entries)
          key: {'x': value.dx, 'y': value.dy},
      },
    });
  }

  void _drag(String id, Offset delta) {
    final next = _positions[id]! + delta;
    setState(
      () => _positions = {
        ..._positions,
        id: Offset(max(0, next.dx), max(0, next.dy)),
      },
    );
  }

  void _drop(String id) {
    final from = _dragStart!;
    final to = _positions[id]!;
    _edit(EditStep(() => _moveTo({id: to}), () => _moveTo({id: from})));
  }

  /// The middle of the view, moved down until it covers nothing.
  Offset _freeSpot() {
    final centre = _view.toScene(_viewport.center(Offset.zero));
    var at = Offset(
      max(0, centre.dx - nodeSize.width / 2),
      max(0, centre.dy - nodeSize.height / 2),
    );
    bool taken() =>
        _positions.values.any((p) => (p & nodeSize).overlaps(at & nodeSize));
    while (taken()) {
      at += Offset(0, nodeSize.height + 16);
    }
    return at;
  }

  List<Json> get _shown => [
    for (final n in _nodes)
      if (!_hidden.contains(layerOf(n['type']))) n,
  ];

  /// Where a palette entry was dropped, in canvas coordinates.
  void _dropped(DragTargetDetails<String> details) {
    final box = _canvas.currentContext!.findRenderObject()! as RenderBox;
    final at = _view.toScene(box.globalToLocal(details.offset));
    _addNode(
      type: details.data,
      at: Offset(
        max(0, at.dx - nodeSize.width / 2),
        max(0, at.dy - nodeSize.height / 2),
      ),
    );
  }

  Future<void> _addNode({String? type, Offset? at}) async {
    final input = await askComponent(context, type: type);
    if (input == null || !mounted) return;
    final place = at ?? _freeSpot();
    // A new component is never added out of sight.
    setState(() => _hidden.remove(layerOf(input['type'])));
    final body = <String, dynamic>{...input}
      ..removeWhere((_, value) => value == null);
    await _edit(
      EditStep(() async {
        final created = await _api.post('$_base/nodes', body);
        final id = created['id'] as String;
        // Redo must recreate the same component.
        body['id'] = id;
        _selected = id;
        await _moveTo({id: place});
      }, () => _api.delete('$_base/nodes/${body['id']}')),
    );
  }

  Future<void> _editNode(Json node) async {
    final input = await askComponent(context, current: node);
    if (input == null) return;
    final path = '$_base/nodes/${node['id']}';
    final before = {
      for (final key in input.keys)
        key: node[key] ?? (key == 'properties' ? <String, dynamic>{} : null),
    };
    await _edit(
      EditStep(() => _api.patch(path, input), () => _api.patch(path, before)),
    );
  }

  static Json _copy(Json from, List<String> keys) => {
    for (final key in keys)
      if (from[key] != null) key: from[key],
  };

  static Json _edgeBody(Json edge) => _copy(edge, const [
    'id',
    'sourceNodeId',
    'targetNodeId',
    'type',
    'direction',
    'properties',
    'verificationStatus',
    'confidence',
  ]);

  Future<void> _deleteNode(Json node) async {
    final id = node['id'] as String;
    final body = _copy(node, const [
      'id',
      'externalId',
      'name',
      'type',
      'description',
      'criticality',
      'environment',
      'properties',
      'tags',
    ]);
    final links = [
      for (final e in _edges)
        if (e['sourceNodeId'] == id || e['targetNodeId'] == id) _edgeBody(e),
    ];
    final at = _positions[id]!;
    _selected = null;
    await _edit(
      EditStep(
        () async {
          for (final link in links) {
            await _api.delete('$_base/edges/${link['id']}');
          }
          await _api.delete('$_base/nodes/$id');
        },
        () async {
          await _api.post('$_base/nodes', body);
          for (final link in links) {
            await _api.post('$_base/edges', link);
          }
          await _moveTo({id: at});
        },
      ),
    );
  }

  String _name(Object? id) =>
      _nodes.firstWhere((n) => n['id'] == id)['name'] as String;

  Future<void> _connect(String source, String target) async {
    setState(() => _connectFrom = null);
    final type = await askLinkType(context, _name(source), _name(target));
    if (type == null) return;
    final body = <String, dynamic>{
      'sourceNodeId': source,
      'targetNodeId': target,
      'type': type,
    };
    await _edit(
      EditStep(() async {
        final created = await _api.post('$_base/edges', body);
        body['id'] = created['id'];
      }, () => _api.delete('$_base/edges/${body['id']}')),
    );
  }

  Future<void> _editLink(Json edge) async {
    final type = await askLinkType(
      context,
      _name(edge['sourceNodeId']),
      _name(edge['targetNodeId']),
      edge['type'] as String,
    );
    if (type == null || type == edge['type']) return;
    final path = '$_base/edges/${edge['id']}';
    await _edit(
      EditStep(
        () => _api.patch(path, {'type': type}),
        () => _api.patch(path, {
          'type': edge['type'],
          'verificationStatus': edge['verificationStatus'],
        }),
      ),
    );
  }

  Future<void> _deleteLink(Json edge) {
    final body = _edgeBody(edge);
    return _edit(
      EditStep(
        () => _api.delete('$_base/edges/${edge['id']}'),
        () => _api.post('$_base/edges', body),
      ),
    );
  }

  Future<void> _autoArrange() async {
    final before = _positions;
    final after = _arranged();
    await _edit(EditStep(() => _moveTo(after), () => _moveTo(before)));
    if (mounted) _fit();
  }

  /// Selects a component and brings it to the middle of the view.
  void _reveal(String id) {
    final at = _positions[id];
    if (at == null) return;
    setState(() {
      _selected = id;
      _hidden.remove(layerOf(_nodes.firstWhere((n) => n['id'] == id)['type']));
    });
    // After the panel for the selection has taken its room.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _show(
        max(_view.value.getMaxScaleOnAxis(), 1),
        at + nodeSize.center(Offset.zero),
        _viewport.center(Offset.zero),
      );
    });
  }

  Future<void> _find() async {
    final id = await findComponent(context, _nodes);
    if (id != null && mounted) _reveal(id);
  }

  Future<void> _showChecks(List<Json> problems) async {
    final id = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Checks'),
        content: SizedBox(
          width: 360,
          child: SingleChildScrollView(
            child: Column(
              children: [
                for (final problem in problems)
                  ListTile(
                    leading: Icon(
                      problem['severity'] == 'ERROR'
                          ? Icons.error_outline
                          : Icons.warning_amber,
                    ),
                    title: Text(problem['message'] as String),
                    subtitle: Text(words(problem['severity'])),
                    onTap: () => Navigator.pop(context, _subject(problem)),
                  ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Close'),
          ),
        ],
      ),
    );
    if (id != null && mounted) _reveal(id);
  }

  /// The component to show for a problem: its own, or a link's source.
  String? _subject(Json problem) {
    final nodes = problem['nodeIds'] as List;
    if (nodes.isNotEmpty) return nodes.first as String;
    final edges = problem['edgeIds'] as List;
    return _edges
        .where((e) => edges.contains(e['id']))
        .map((e) => e['sourceNodeId'] as String)
        .firstOrNull;
  }

  void _tap(String id) {
    final from = _connectFrom;
    if (from != null && from != id) {
      _connect(from, id);
    } else {
      setState(() => _selected = _selected == id ? null : id);
    }
  }

  Json? get _selectedNode =>
      _nodes.where((n) => n['id'] == _selected).firstOrNull;

  @override
  Widget build(BuildContext context) {
    final graph = ref.watch(getProvider(_graphPath));
    final layout = ref.watch(getProvider(_layoutPath));
    final draft = (graph.value as Json?)?['version']?['status'] == 'DRAFT';

    final problems = [
      if (draft)
        ...(ref.watch(getProvider(_checkPath)).value as List? ?? const [])
            .cast<Json>(),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text(draft ? 'Edit architecture' : 'Architecture graph'),
        actions: [
          IconButton(
            tooltip: 'Find component',
            icon: const Icon(Icons.search),
            onPressed: graph.hasValue ? _find : null,
          ),
          PopupMenuButton<String>(
            tooltip: 'Layers',
            icon: const Icon(Icons.layers_outlined),
            itemBuilder: (context) => [
              for (final layer in layers.keys)
                CheckedPopupMenuItem(
                  value: layer,
                  checked: !_hidden.contains(layer),
                  child: Text(layer),
                ),
            ],
            onSelected: (layer) => setState(() {
              if (!_hidden.remove(layer)) _hidden.add(layer);
            }),
          ),
          if (draft) ...[
            if (problems.isNotEmpty)
              IconButton(
                tooltip: 'Checks',
                icon: Badge.count(
                  count: problems.length,
                  child: const Icon(Icons.rule),
                ),
                onPressed: () => _showChecks(problems),
              ),
            IconButton(
              tooltip: 'Undo',
              icon: const Icon(Icons.undo),
              onPressed: _history.canUndo && !_busy ? _undo : null,
            ),
            IconButton(
              tooltip: 'Redo',
              icon: const Icon(Icons.redo),
              onPressed: _history.canRedo && !_busy ? _redo : null,
            ),
          ],
        ],
      ),
      // Positions are a convenience: without them the layout is automatic.
      body: layout.isLoading && !layout.hasValue
          ? const Center(child: CircularProgressIndicator())
          : AsyncView(
              value: graph,
              onRetry: () => ref.invalidate(getProvider(_graphPath)),
              builder: (data) {
                _place(
                  data as Json,
                  (layout.value?['positions'] as Json?) ?? const {},
                );
                return _shortcuts(_body(draft), draft);
              },
            ),
    );
  }

  Widget _shortcuts(Widget child, bool draft) => CallbackShortcuts(
    bindings: {
      for (final meta in [false, true]) ...{
        SingleActivator(LogicalKeyboardKey.keyF, control: !meta, meta: meta):
            _find,
        if (draft) ...{
          SingleActivator(LogicalKeyboardKey.keyZ, control: !meta, meta: meta):
              _undo,
          SingleActivator(
            LogicalKeyboardKey.keyZ,
            control: !meta,
            meta: meta,
            shift: true,
          ): _redo,
          SingleActivator(LogicalKeyboardKey.keyY, control: !meta, meta: meta):
              _redo,
        },
      },
      if (draft)
        const SingleActivator(LogicalKeyboardKey.delete): () {
          final node = _selectedNode;
          if (node != null) _deleteNode(node);
        },
      const SingleActivator(LogicalKeyboardKey.escape): () =>
          setState(() => _connectFrom = null),
    },
    child: Focus(autofocus: true, child: child),
  );

  Widget _body(bool draft) {
    if (_nodes.isEmpty && !draft) {
      return const Center(child: Text('This version has no components.'));
    }
    final colors = Theme.of(context).colorScheme;
    final shown = _shown;
    final shownIds = {for (final n in shown) n['id'] as String};
    final links = [
      for (final e in _edges)
        if (shownIds.contains(e['sourceNodeId']) &&
            shownIds.contains(e['targetNodeId']))
          e,
    ];
    final places = {for (final id in shownIds) id: _positions[id]!};
    final selected = shownIds.contains(_selected) ? _selectedNode : null;
    final content = _content;
    // Room to drag beyond what is there now.
    final room = draft ? 600.0 : 0.0;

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
        if (_connectFrom case final from?)
          Material(
            color: colors.secondaryContainer,
            child: ListTile(
              dense: true,
              title: Text('Select what ${_name(from)} links to.'),
              trailing: TextButton(
                onPressed: () => setState(() => _connectFrom = null),
                child: const Text('Cancel'),
              ),
            ),
          ),
        if (shown.length < _nodes.length)
          Material(
            color: colors.surfaceContainerHigh,
            child: ListTile(
              dense: true,
              title: Text(
                'Layers hidden: ${_nodes.length - shown.length} component(s)',
              ),
              trailing: TextButton(
                onPressed: () => setState(_hidden.clear),
                child: const Text('Show all'),
              ),
            ),
          ),
        Expanded(
          child: LayoutBuilder(
            builder: (context, constraints) {
              _viewport = constraints.biggest;
              if (!_fitted) {
                _fitted = true;
                _fit();
              }
              return Stack(
                children: [
                  DragTarget<String>(
                    onWillAcceptWithDetails: (_) => draft && !_busy,
                    onAcceptWithDetails: _dropped,
                    builder: (context, _, _) => InteractiveViewer(
                      key: _canvas,
                      transformationController: _view,
                      constrained: false,
                      boundaryMargin: const EdgeInsets.all(600),
                      minScale: 0.1,
                      maxScale: 2.5,
                      // Screen-reader support for hundreds of nodes makes every
                      // pan stall; the version screen lists them as text.
                      child: Semantics(
                        label: shown.length > _mostSpoken
                            ? 'Drawing of ${shown.length} components. The '
                                  'version screen lists them as text.'
                            : null,
                        child: ExcludeSemantics(
                          excluding: shown.length > _mostSpoken,
                          child: SizedBox(
                            width: max(content.right + room, _viewport.width),
                            height: max(
                              content.bottom + room,
                              _viewport.height,
                            ),
                            child: Stack(
                              children: [
                                for (final MapEntry(key: zone, value: box)
                                    in zoneBoxes(shown, places).entries)
                                  Positioned.fromRect(
                                    rect: box,
                                    child: _zone(zone, colors),
                                  ),
                                Positioned.fill(
                                  child: CustomPaint(
                                    painter: EdgePainter(
                                      edges: links,
                                      positions: _positions,
                                      highlighted: _highlight?.edgeIds,
                                      colors: colors,
                                      labelAll: _edges.length <= 30,
                                      fontFamily: Theme.of(
                                        context,
                                      ).textTheme.labelSmall?.fontFamily,
                                    ),
                                  ),
                                ),
                                for (final node in shown) _node(node, draft),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  if (shown.length > 1)
                    Positioned(
                      right: 12,
                      bottom: 12,
                      child: Minimap(
                        view: _view,
                        viewport: _viewport,
                        positions: places,
                        onMove: (scene) => _show(
                          _view.value.getMaxScaleOnAxis(),
                          scene,
                          _viewport.center(Offset.zero),
                        ),
                      ),
                    ),
                  if (draft)
                    Positioned(
                      left: 12,
                      top: 12,
                      child: Row(
                        children: [
                          FilledButton.icon(
                            icon: const Icon(Icons.add),
                            label: const Text('Add component'),
                            onPressed: _busy ? null : _addNode,
                          ),
                          const SizedBox(width: 8),
                          FilledButton.tonalIcon(
                            icon: const Icon(Icons.palette_outlined),
                            label: const Text('Palette'),
                            onPressed: () =>
                                setState(() => _palette = !_palette),
                          ),
                        ],
                      ),
                    ),
                  if (draft && _palette)
                    Positioned(
                      left: 12,
                      top: 64,
                      bottom: 12,
                      child: Palette(
                        icons: _icons,
                        onAdd: (type) => _addNode(type: type),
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
                            onPressed: () => _zoom(1.25),
                          ),
                          IconButton(
                            tooltip: 'Zoom out',
                            icon: const Icon(Icons.remove),
                            onPressed: () => _zoom(0.8),
                          ),
                          IconButton(
                            tooltip: 'Fit to view',
                            icon: const Icon(Icons.fit_screen),
                            onPressed: _fit,
                          ),
                          if (draft)
                            IconButton(
                              tooltip: 'Auto arrange',
                              icon: const Icon(Icons.auto_fix_high),
                              onPressed: _busy ? null : _autoArrange,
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
          NodePanel(
            node: selected,
            nodes: _nodes,
            edges: _edges,
            onTrace: draft ? null : () => _trace(selected),
            onEdit: draft ? () => _editNode(selected) : null,
            onConnect: draft
                ? () => setState(() => _connectFrom = selected['id'] as String)
                : null,
            onDelete: draft ? () => _deleteNode(selected) : null,
            onEditLink: _editLink,
            onDeleteLink: _deleteLink,
          )
        else
          Padding(
            padding: const EdgeInsets.all(8),
            child: Text(
              draft
                  ? 'Drag to arrange. Select a component to edit or connect it. '
                        'Changes are saved as you make them.'
                  : 'Arrows point to what a component needs. Dashed links are '
                        'not confirmed. Select a component for details.',
              textAlign: TextAlign.center,
            ),
          ),
      ],
    );
  }

  Widget _zone(String name, ColorScheme colors) => IgnorePointer(
    child: DecoratedBox(
      decoration: BoxDecoration(
        border: Border.all(color: colors.tertiary, width: 1.5),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(10, 4, 10, 0),
        child: Text(
          'Zone: $name',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(fontSize: 11, color: colors.tertiary),
        ),
      ),
    ),
  );

  Widget _node(Json node, bool draft) {
    final id = node['id'] as String;
    final colors = Theme.of(context).colorScheme;
    final highlight = _highlight;
    final on = highlight?.nodeIds.contains(id) ?? false;
    final origin = highlight?.originId == id;
    final selected = _selected == id;
    final at = _positions[id]!;
    final movable = draft && !_busy;

    return Positioned(
      key: ValueKey(id),
      left: at.dx,
      top: at.dy,
      width: nodeSize.width,
      height: nodeSize.height,
      child: GestureDetector(
        // Count the movement that started the drag, or the box lags behind.
        dragStartBehavior: DragStartBehavior.down,
        onPanStart: movable ? (_) => _dragStart = _positions[id] : null,
        onPanUpdate: movable ? (d) => _drag(id, d.delta) : null,
        onPanEnd: movable ? (_) => _drop(id) : null,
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
              onTap: () => _tap(id),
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
      ),
    );
  }
}
