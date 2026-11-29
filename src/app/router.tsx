import { createBrowserRouter, type RouteObject } from 'react-router'
import { AlertsPage } from '@/features/alerts/AlertsPage'
import { CheckEmailPage } from '@/features/auth-ui/CheckEmailPage'
import { InvitePage } from '@/features/auth-ui/InvitePage'
import { OnboardingPage } from '@/features/auth-ui/OnboardingPage'
import { WelcomePage } from '@/features/auth-ui/WelcomePage'
import { ComposerPage } from '@/features/composer/ComposerPage'
import { FeedPage } from '@/features/feed/FeedPage'
import { PeoplePage } from '@/features/people/PeoplePage'
import { PostDetailPage } from '@/features/post-detail/PostDetailPage'
import { ProfilePage } from '@/features/profile/ProfilePage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { NotFoundPage } from './NotFoundPage'
import { RootLayout } from './RootLayout'
import { AppLayout } from './layouts/AppLayout'
import { AuthLayout } from './layouts/AuthLayout'

/** SPEC §6.1 route table. `/dev/ui` exists only in development, and is lazy so it never reaches the build. */
export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: 'welcome', element: <WelcomePage /> },
          { path: 'welcome/check-email', element: <CheckEmailPage /> },
          { path: 'invite', element: <InvitePage /> },
          { path: 'onboarding', element: <OnboardingPage /> },
        ],
      },
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <FeedPage /> },
          { path: 'p/:postId', element: <PostDetailPage /> },
          { path: 'compose', element: <ComposerPage /> },
          { path: 'people', element: <PeoplePage /> },
          { path: 'u/:handle', element: <ProfilePage /> },
          { path: 'alerts', element: <AlertsPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      ...(import.meta.env.DEV
        ? [
            {
              path: 'dev/ui',
              HydrateFallback: () => null,
              lazy: () => import('./dev/UiGallery').then((m) => ({ Component: m.default })),
            },
          ]
        : []),
    ],
  },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
