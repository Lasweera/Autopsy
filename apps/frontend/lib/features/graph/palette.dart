import 'package:flutter/material.dart';

import '../../core/labels.dart';

/// Component types grouped into layers, for the palette and the filter.
const layers = {
  'Application': ['APPLICATION', 'FRONTEND', 'BACKEND', 'MICROSERVICE'],
  'Data': ['DATABASE', 'CACHE', 'MESSAGE_QUEUE', 'EVENT_BUS'],
  'Compute': ['CONTAINER', 'CLUSTER', 'SERVER'],
  'Network': ['GATEWAY', 'LOAD_BALANCER', 'DNS', 'FIREWALL'],
  'Identity': ['SERVICE_ACCOUNT', 'IDENTITY_PROVIDER', 'SECRET_STORE'],
  'External': ['EXTERNAL_API', 'PAYMENT_PROVIDER'],
  'Other': ['OTHER'],
};

String layerOf(Object? type) =>
    layers.entries
        .where((l) => l.value.contains(type))
        .map((l) => l.key)
        .firstOrNull ??
    'Other';

/// Types to drag onto the canvas, or to press for the middle of the view.
class Palette extends StatelessWidget {
  const Palette({super.key, required this.icons, required this.onAdd});

  final Map<String, IconData> icons;
  final ValueChanged<String> onAdd;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 210,
    child: Card(
      child: ListView(
        padding: const EdgeInsets.symmetric(vertical: 8),
        children: [
          for (final MapEntry(key: layer, value: types) in layers.entries) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
              child: Semantics(
                header: true,
                child: Text(
                  layer,
                  style: Theme.of(context).textTheme.labelLarge,
                ),
              ),
            ),
            for (final type in types)
              Draggable<String>(
                data: type,
                dragAnchorStrategy: pointerDragAnchorStrategy,
                feedback: Material(
                  elevation: 4,
                  child: Padding(
                    padding: const EdgeInsets.all(8),
                    child: Text(words(type)),
                  ),
                ),
                child: ListTile(
                  dense: true,
                  visualDensity: VisualDensity.compact,
                  leading: Icon(icons[type] ?? Icons.category_outlined),
                  title: Text(words(type)),
                  onTap: () => onAdd(type),
                ),
              ),
          ],
        ],
      ),
    ),
  );
}
