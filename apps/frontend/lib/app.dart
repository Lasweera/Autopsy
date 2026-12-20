import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/api_client.dart';
import 'features/auth/sign_in_screen.dart';
import 'features/projects/projects_screen.dart';

class AutopsyApp extends ConsumerWidget {
  const AutopsyApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final signedIn = ref.watch(sessionProvider) != null;
    return MaterialApp(
      // A new navigator when the session changes, so no screen survives it.
      key: ValueKey(signedIn),
      title: 'Architecture Autopsy',
      theme: ThemeData(colorSchemeSeed: Colors.blueGrey),
      darkTheme: ThemeData(
        colorSchemeSeed: Colors.blueGrey,
        brightness: Brightness.dark,
      ),
      home: signedIn ? const ProjectsScreen() : const SignInScreen(),
    );
  }
}
