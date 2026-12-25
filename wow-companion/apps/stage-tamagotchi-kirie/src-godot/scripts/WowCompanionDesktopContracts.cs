using System.Text.Json.Serialization;
using Eventa;
using GdKirie.EventaAdapter;

internal sealed record EmptyPayload;
internal sealed record OpenSettingsPayload(string? Route);
internal sealed record SettingsNavigatePayload(string Route);
internal sealed record OpenDevtoolsWindowPayload(
    string Key,
    string? Route,
    int? Width,
    int? Height,
    int? X,
    int? Y);
internal sealed record AuthTokensPayload(
    string AccessToken,
    string? RefreshToken,
    string? IdToken,
    int ExpiresIn);
internal sealed record AuthErrorPayload(string Error);
internal sealed record AuthConfigurationPayload(string ClientId, string ServerUrl);
internal sealed record DesktopDisplayBoundsPayload(int X, int Y, int Width, int Height);
internal sealed record DesktopDisplaySnapshotPayload(
    DesktopDisplayBoundsPayload Bounds,
    DesktopDisplayBoundsPayload WorkArea,
    float Scale);
internal sealed record MicrophonePermissionStatePayload(string Permission, string State);
internal sealed record MicrophonePermissionPromptPayload(string Permission, string PromptId);
internal sealed record MicrophonePermissionPromptSnapshotPayload(string Permission, string? PromptId);
internal sealed record MicrophonePermissionDecisionPayload(string PromptId, string Decision);
internal sealed record MicrophonePermissionPromptDismissedPayload(string PromptId);
internal sealed record SpotlightAcceleratorPayload(string Key, string[] Modifiers);
internal sealed record SpotlightShortcutSetPayload(SpotlightAcceleratorPayload? Accelerator);
internal sealed record SpotlightShortcutRegistrationResultPayload(
    string Id,
    bool Ok,
    string? Reason,
    SpotlightAcceleratorPayload? ActualAccelerator);

internal static class WowCompanionDesktopEvents
{
    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> OpenOnboarding =
        new("eventa:invoke:electron:windows:onboarding:open");

    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> CloseOnboarding =
        new("eventa:invoke:electron:windows:onboarding:close");

    public static readonly InvokeEventDefinition<EmptyPayload, OpenSettingsPayload> OpenSettings =
        new("eventa:invoke:electron:windows:settings:open");

    public static readonly EventDefinition<SettingsNavigatePayload> SettingsNavigate =
        new("eventa:event:electron:windows:settings:navigate");

    public static readonly EventDefinition<EmptyPayload> SettingsReady =
        new("eventa:event:electron:windows:settings:ready");

    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> OpenChat =
        new("eventa:invoke:electron:windows:chat:open");

    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> OpenMainDevtools =
        new("eventa:invoke:electron:windows:main:devtools:open");

    public static readonly InvokeEventDefinition<EmptyPayload, OpenDevtoolsWindowPayload> OpenDevtoolsWindow =
        new("eventa:invoke:electron:windows:devtools:open");

    public static readonly EventDefinition<EmptyPayload> ChatReady =
        new("eventa:event:electron:windows:chat:ready");

    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> QuitApp =
        new("eventa:invoke:electron:app:quit");

    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> AuthStartLogin =
        new("eventa:invoke:electron:auth:start-login");

    public static readonly EventDefinition<AuthTokensPayload> AuthCallback =
        new("eventa:event:electron:auth:callback");

    public static readonly EventDefinition<AuthErrorPayload> AuthCallbackError =
        new("eventa:event:electron:auth:callback-error");

    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> AuthLogout =
        new("eventa:invoke:electron:auth:logout");

    public static readonly InvokeEventDefinition<EmptyPayload, AuthConfigurationPayload> AuthConfigure =
        new("eventa:invoke:wow-companion:auth:configure");

    public static readonly InvokeEventDefinition<DesktopDisplaySnapshotPayload, EmptyPayload> GetCurrentDisplaySnapshot =
        new("eventa:invoke:wow-companion:desktop:current-display:get");

    public static readonly InvokeEventDefinition<MicrophonePermissionStatePayload, EmptyPayload>
        GetMicrophonePermissionState =
            new("eventa:invoke:wow-companion:permissions:microphone:get-state");

    public static readonly InvokeEventDefinition<MicrophonePermissionPromptSnapshotPayload, EmptyPayload>
        GetMicrophonePermissionPrompt =
            new("eventa:invoke:wow-companion:permissions:microphone:get-prompt");

    public static readonly InvokeEventDefinition<MicrophonePermissionStatePayload, EmptyPayload>
        ResetMicrophonePermission =
            new("eventa:invoke:wow-companion:permissions:microphone:reset");

    public static readonly InvokeEventDefinition<EmptyPayload, MicrophonePermissionDecisionPayload>
        ResolveMicrophonePermissionPrompt =
            new("eventa:invoke:wow-companion:permissions:microphone:resolve-prompt");

    public static readonly EventDefinition<MicrophonePermissionStatePayload>
        MicrophonePermissionStateChanged =
            new("eventa:event:wow-companion:permissions:microphone:state-changed");

    public static readonly EventDefinition<MicrophonePermissionPromptPayload>
        MicrophonePermissionPromptRequested =
            new("eventa:event:wow-companion:permissions:microphone:prompt-requested");

    public static readonly EventDefinition<MicrophonePermissionPromptDismissedPayload>
        MicrophonePermissionPromptDismissed =
            new("eventa:event:wow-companion:permissions:microphone:prompt-dismissed");

    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> OpenSpotlight =
        new("eventa:invoke:electron:windows:spotlight:open");

    public static readonly InvokeEventDefinition<EmptyPayload, EmptyPayload> HideSpotlight =
        new("eventa:invoke:electron:windows:spotlight:hide");

    public static readonly InvokeEventDefinition<SpotlightAcceleratorPayload, EmptyPayload>
        GetSpotlightShortcut =
            new("eventa:invoke:electron:windows:spotlight:shortcut:get");

    public static readonly InvokeEventDefinition<
        SpotlightShortcutRegistrationResultPayload,
        SpotlightShortcutSetPayload> SetSpotlightShortcut =
            new("eventa:invoke:electron:windows:spotlight:shortcut:set");

    public static readonly EventDefinition<SpotlightAcceleratorPayload> SpotlightShortcutChanged =
        new("eventa:event:wow-companion:windows:spotlight:shortcut-changed");
}

internal static class WowCompanionDesktopContracts
{
    public static KirieEventaJsonRegistry Register(KirieEventaJsonRegistry registry)
    {
        return registry
            .RegisterInvoke(
                WowCompanionDesktopEvents.OpenOnboarding,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.CloseOnboarding,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.OpenSettings,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.OpenSettingsPayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.SettingsNavigate,
                WowCompanionDesktopJsonContext.Default.SettingsNavigatePayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.SettingsReady,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.OpenChat,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.OpenMainDevtools,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.OpenDevtoolsWindow,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.OpenDevtoolsWindowPayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.ChatReady,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.QuitApp,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.AuthStartLogin,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.AuthCallback,
                WowCompanionDesktopJsonContext.Default.AuthTokensPayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.AuthCallbackError,
                WowCompanionDesktopJsonContext.Default.AuthErrorPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.AuthLogout,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.AuthConfigure,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.AuthConfigurationPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.GetCurrentDisplaySnapshot,
                WowCompanionDesktopJsonContext.Default.DesktopDisplaySnapshotPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.GetMicrophonePermissionState,
                WowCompanionDesktopJsonContext.Default.MicrophonePermissionStatePayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.GetMicrophonePermissionPrompt,
                WowCompanionDesktopJsonContext.Default.MicrophonePermissionPromptSnapshotPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.ResetMicrophonePermission,
                WowCompanionDesktopJsonContext.Default.MicrophonePermissionStatePayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.ResolveMicrophonePermissionPrompt,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.MicrophonePermissionDecisionPayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.MicrophonePermissionStateChanged,
                WowCompanionDesktopJsonContext.Default.MicrophonePermissionStatePayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.MicrophonePermissionPromptRequested,
                WowCompanionDesktopJsonContext.Default.MicrophonePermissionPromptPayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.MicrophonePermissionPromptDismissed,
                WowCompanionDesktopJsonContext.Default.MicrophonePermissionPromptDismissedPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.OpenSpotlight,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.HideSpotlight,
                WowCompanionDesktopJsonContext.Default.EmptyPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.GetSpotlightShortcut,
                WowCompanionDesktopJsonContext.Default.SpotlightAcceleratorPayload,
                WowCompanionDesktopJsonContext.Default.EmptyPayload)
            .RegisterInvoke(
                WowCompanionDesktopEvents.SetSpotlightShortcut,
                WowCompanionDesktopJsonContext.Default.SpotlightShortcutRegistrationResultPayload,
                WowCompanionDesktopJsonContext.Default.SpotlightShortcutSetPayload)
            .RegisterEvent(
                WowCompanionDesktopEvents.SpotlightShortcutChanged,
                WowCompanionDesktopJsonContext.Default.SpotlightAcceleratorPayload);
    }
}

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(EmptyPayload))]
[JsonSerializable(typeof(OpenSettingsPayload))]
[JsonSerializable(typeof(SettingsNavigatePayload))]
[JsonSerializable(typeof(OpenDevtoolsWindowPayload))]
[JsonSerializable(typeof(AuthTokensPayload))]
[JsonSerializable(typeof(AuthErrorPayload))]
[JsonSerializable(typeof(AuthConfigurationPayload))]
[JsonSerializable(typeof(DesktopDisplayBoundsPayload))]
[JsonSerializable(typeof(DesktopDisplaySnapshotPayload))]
[JsonSerializable(typeof(MicrophonePermissionStatePayload))]
[JsonSerializable(typeof(MicrophonePermissionPromptPayload))]
[JsonSerializable(typeof(MicrophonePermissionPromptSnapshotPayload))]
[JsonSerializable(typeof(MicrophonePermissionDecisionPayload))]
[JsonSerializable(typeof(MicrophonePermissionPromptDismissedPayload))]
[JsonSerializable(typeof(SpotlightAcceleratorPayload))]
[JsonSerializable(typeof(SpotlightShortcutSetPayload))]
[JsonSerializable(typeof(SpotlightShortcutRegistrationResultPayload))]
internal sealed partial class WowCompanionDesktopJsonContext : JsonSerializerContext;
