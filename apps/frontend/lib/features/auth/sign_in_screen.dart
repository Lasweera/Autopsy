import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/api_status.dart';

class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key});

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _creating = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy || !_form.currentState!.validate()) return;
    final api = ref.read(apiProvider);
    final session = ref.read(sessionProvider.notifier);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await api.post(
        _creating ? '/auth/register' : '/auth/login',
        {'email': _email.text.trim(), 'password': _password.text},
      );
      session.start(result['token'] as String);
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ready = ref.watch(apiReadyProvider);
    final (icon, status) = switch (ready) {
      AsyncValue(isLoading: true) => (Icons.sync, 'Checking API'),
      AsyncValue(value: true) => (Icons.check_circle_outline, 'API ready'),
      _ => (Icons.error_outline, 'API unavailable'),
    };
    return Scaffold(
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 360),
            child: Form(
              key: _form,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Architecture Autopsy',
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _email,
                    decoration: const InputDecoration(labelText: 'Email'),
                    keyboardType: TextInputType.emailAddress,
                    validator: (v) =>
                        (v ?? '').contains('@') ? null : 'Enter your email',
                  ),
                  TextFormField(
                    controller: _password,
                    decoration: const InputDecoration(labelText: 'Password'),
                    obscureText: true,
                    onFieldSubmitted: (_) => _submit(),
                    validator: (v) => (v ?? '').length >= (_creating ? 12 : 1)
                        ? null
                        : _creating
                        ? 'Use at least 12 characters'
                        : 'Enter your password',
                  ),
                  if (_error != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Text(
                        _error!,
                        style: TextStyle(
                          color: Theme.of(context).colorScheme.error,
                        ),
                      ),
                    ),
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: Text(_creating ? 'Create account' : 'Sign in'),
                  ),
                  TextButton(
                    onPressed: () => setState(() => _creating = !_creating),
                    child: Text(
                      _creating
                          ? 'I already have an account'
                          : 'Create a new account',
                    ),
                  ),
                  if (!_creating)
                    TextButton(
                      onPressed: () => showDialog<void>(
                        context: context,
                        builder: (_) => _ResetDialog(email: _email.text.trim()),
                      ),
                      child: const Text('Forgot your password?'),
                    ),
                  TextButton.icon(
                    onPressed: () => ref.invalidate(apiReadyProvider),
                    icon: Icon(icon),
                    label: Text(status),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Asks for a code by email, then takes the code and a new password.
class _ResetDialog extends ConsumerStatefulWidget {
  const _ResetDialog({required this.email});

  final String email;

  @override
  ConsumerState<_ResetDialog> createState() => _ResetDialogState();
}

class _ResetDialogState extends ConsumerState<_ResetDialog> {
  late final _email = TextEditingController(text: widget.email);
  final _code = TextEditingController();
  final _password = TextEditingController();
  bool _sent = false;
  String? _message;

  @override
  void dispose() {
    _email.dispose();
    _code.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() step) async {
    try {
      await step();
    } on ApiException catch (error) {
      if (mounted) setState(() => _message = error.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.read(apiProvider);
    final navigator = Navigator.of(context);
    final messenger = ScaffoldMessenger.of(context);
    return AlertDialog(
      title: const Text('Reset your password'),
      content: SizedBox(
        width: 360,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: _email,
              decoration: const InputDecoration(labelText: 'Email'),
              enabled: !_sent,
            ),
            if (_sent) ...[
              const SizedBox(height: 8),
              const Text(
                'If that address has an account, a code is on its way. '
                'It works once, for 30 minutes.',
              ),
              TextField(
                controller: _code,
                decoration: const InputDecoration(labelText: 'Code'),
              ),
              TextField(
                controller: _password,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'New password (12 or more characters)',
                ),
              ),
            ],
            if (_message != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  _message!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
        FilledButton(
          onPressed: () => _run(() async {
            if (!_sent) {
              await api.post('/auth/password-reset/request', {
                'email': _email.text.trim(),
              });
              if (mounted) setState(() => _sent = true);
            } else {
              await api.post('/auth/password-reset/confirm', {
                'code': _code.text.trim(),
                'newPassword': _password.text,
              });
              if (!mounted) return;
              navigator.pop();
              messenger.showSnackBar(
                const SnackBar(
                  content: Text('Password changed. Sign in with the new one.'),
                ),
              );
            }
          }),
          child: Text(_sent ? 'Change password' : 'Send a code'),
        ),
      ],
    );
  }
}
