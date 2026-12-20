import 'package:flutter/material.dart';

import '../../core/labels.dart';
import 'zones.dart';

typedef Json = Map<String, dynamic>;

/// What is known about the selected component, and what can be done with it.
class NodePanel extends StatelessWidget {
  const NodePanel({
    super.key,
    required this.node,
    required this.nodes,
    required this.edges,
    this.onTrace,
    this.onEdit,
    this.onConnect,
    this.onDelete,
    this.onEditLink,
    this.onDeleteLink,
  });

  final Json node;
  final List<Json> nodes;
  final List<Json> edges;
  final VoidCallback? onTrace;
  final VoidCallback? onEdit;
  final VoidCallback? onConnect;
  final VoidCallback? onDelete;
  final void Function(Json edge)? onEditLink;
  final void Function(Json edge)? onDeleteLink;

  @override
  Widget build(BuildContext context) {
    final names = {for (final n in nodes) n['id']: n['name'] as String};
    final out = [
      for (final e in edges)
        if (e['sourceNodeId'] == node['id']) e,
    ];
    final into = [
      for (final e in edges)
        if (e['targetNodeId'] == node['id']) e,
    ];
    final byId = {for (final n in nodes) n['id']: n};
    String boundary(Json e) =>
        crossesBoundary(byId[e['sourceNodeId']], byId[e['targetNodeId']])
        ? ', crosses a trust boundary'
        : '';
    final owner = (node['properties'] as Map?)?['owner'];
    final details = [
      if (zoneOf(node) case final zone?) 'Trust zone: $zone',
      if (node['environment'] case final String value) 'Environment: $value',
      if (owner != null) 'Owner: $owner',
      if (node['description'] case final String value) value,
    ].join('\n');
    String listed(List<Json> links, String end) => links.isEmpty
        ? 'nothing'
        : links
              .map(
                (e) =>
                    '${names[e[end]]} '
                    '(${words(e['type']).toLowerCase()}${boundary(e)})',
              )
              .join(', ');

    Widget chip(Json edge, String text) => InputChip(
      avatar: boundary(edge).isEmpty
          ? null
          : const Icon(
              Icons.shield_outlined,
              semanticLabel: 'Crosses a trust boundary',
            ),
      label: Text('$text · ${words(edge['type'])}'),
      tooltip: 'Change relationship type',
      deleteButtonTooltipMessage: 'Remove relationship',
      onPressed: () => onEditLink!(edge),
      onDeleted: () => onDeleteLink!(edge),
    );

    return Material(
      elevation: 3,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 200),
        child: SingleChildScrollView(
          child: ListTile(
            title: Text(
              '${node['name']} · ${words(node['type'])} · '
              'criticality ${words(node['criticality']).toLowerCase()}',
            ),
            subtitle: onEdit == null
                ? Text(
                    '${details.isEmpty ? '' : '$details\n'}'
                    'Links to: ${listed(out, 'targetNodeId')}\n'
                    'Linked from: ${listed(into, 'sourceNodeId')}',
                  )
                : Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    children: [
                      if (details.isNotEmpty)
                        SizedBox(width: double.infinity, child: Text(details)),
                      OutlinedButton(
                        onPressed: onEdit,
                        child: const Text('Edit'),
                      ),
                      OutlinedButton(
                        onPressed: onConnect,
                        child: const Text('Connect'),
                      ),
                      TextButton(
                        onPressed: onDelete,
                        child: const Text('Delete'),
                      ),
                      for (final e in out)
                        chip(e, '→ ${names[e['targetNodeId']]}'),
                      for (final e in into)
                        chip(e, '← ${names[e['sourceNodeId']]}'),
                    ],
                  ),
            trailing: onTrace == null
                ? null
                : OutlinedButton(
                    onPressed: onTrace,
                    child: const Text('Trace failure'),
                  ),
          ),
        ),
      ),
    );
  }
}
