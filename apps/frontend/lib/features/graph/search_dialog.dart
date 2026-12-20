import 'package:flutter/material.dart';

import '../../core/labels.dart';

/// Finds a component by name, type, environment, owner or zone. Returns its ID.
Future<String?> findComponent(
  BuildContext context,
  List<Map<String, dynamic>> nodes,
) => showDialog(context: context, builder: (_) => _SearchDialog(nodes));

class _SearchDialog extends StatefulWidget {
  const _SearchDialog(this.nodes);

  final List<Map<String, dynamic>> nodes;

  @override
  State<_SearchDialog> createState() => _SearchDialogState();
}

class _SearchDialogState extends State<_SearchDialog> {
  String _query = '';

  List<Map<String, dynamic>> get _matches {
    final query = _query.trim().toLowerCase();
    bool match(Map<String, dynamic> node) {
      final properties = node['properties'] as Map?;
      return [
        node['name'],
        words(node['type']),
        node['environment'],
        properties?['owner'],
        properties?['trustZone'],
      ].any((value) => '${value ?? ''}'.toLowerCase().contains(query));
    }

    return widget.nodes.where(match).toList()
      ..sort((a, b) => '${a['name']}'.compareTo('${b['name']}'));
  }

  @override
  Widget build(BuildContext context) {
    final matches = _matches;
    return AlertDialog(
      title: const Text('Find a component'),
      content: SizedBox(
        width: 360,
        height: 360,
        child: Column(
          children: [
            TextField(
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Name, type, environment, owner or zone',
              ),
              onChanged: (value) => setState(() => _query = value),
              onSubmitted: (_) {
                if (matches.isNotEmpty) {
                  Navigator.pop(context, matches.first['id']);
                }
              },
            ),
            Expanded(
              child: matches.isEmpty
                  ? const Center(child: Text('Nothing matches.'))
                  : ListView(
                      children: [
                        for (final node in matches)
                          ListTile(
                            title: Text(node['name'] as String),
                            subtitle: Text(words(node['type'])),
                            onTap: () => Navigator.pop(context, node['id']),
                          ),
                      ],
                    ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
      ],
    );
  }
}
