import type { ComponentType } from 'react'
import { Outlet, createBrowserRouter, type RouteObject } from 'react-router'
import { RequireSession, StartingUp } from '@/features/auth-ui/RequireSession'
import { SignedOutOnly } from '@/features/auth-ui/SignedOutOnly'
import { FeedPrefetch } from '@/features/feed/FeedPrefetch'
import { HOME_HANDLE } from '@/features/feed/home-handle'
import { HomePage } from '@/features/feed/HomePage'
import { RootLayout } from './RootLayout'
import { PageError, RouteError } from './RouteError'
import { AppLayout, type RouteHandle } from './layouts/AppLayout'
import { AuthLayout } from './layouts/AuthLayout'

/** Lazy route: the page chunk loads on first visit; named exports are mapped to `Component`. */
function page<T extends Record<string, unknown>>(load: () => Promise<T>, name: keyof T & string): RouteObject['lazy'] {
  return async () => ({ Component: (await load())[name] as ComponentType })
}

const threadScreen = page(() => import('@/features/messages/ThreadPage'), 'ThreadPage')

/**
 * SPEC §6.1 route table. Feed and the layouts are eager; every other page is its own chunk.
 * `/dev/ui` exists only in development, and is lazy so it never reaches the build.
 */
export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    // While the first route's chunk loads: the app-start loading screen, with the session read started; the shell
    // appears with the page, not before it.
    HydrateFallback: StartingUp,
    // A failure at start-up or outside the shell (offline, say): Pit's problem state, never React Router's default page.
    ErrorBoundary: RouteError,
    children: [
      {
        // The signed-out screens' layout (the card and its backdrop) is not needed by a signed-in start: its chunk loads with /welcome.
        lazy: page(() => import('./layouts/SignInLayout'), 'SignInLayout'),
        children: [
          {
            element: <SignedOutOnly />,
            children: [
              { path: 'welcome', lazy: page(() => import('@/features/auth-ui/WelcomePage'), 'WelcomePage') },
              {
                path: 'welcome/create',
                lazy: page(() => import('@/features/auth-ui/CreateAccountPage'), 'CreateAccountPage'),
              },
            ],
          },
        ],
      },
      {
        // RequireSession is outside the card, so the app-start loading screen stands alone, as it does for the app shell.
        element: (
          <RequireSession>
            <Outlet />
          </RequireSession>
        ),
        children: [
          {
            element: <AuthLayout />,
            children: [
              { path: 'onboarding', lazy: page(() => import('@/features/auth-ui/OnboardingPage'), 'OnboardingPage') },
            ],
          },
        ],
      },
      {
        element: (
          <RequireSession whileLoading={<FeedPrefetch />}>
            <AppLayout />
          </RequireSession>
        ),
        children: [
          {
            // A page that fails to load shows the problem state inside the shell, which stays.
            ErrorBoundary: PageError,
            children: [
              { index: true, element: <HomePage />, handle: HOME_HANDLE },
              { path: 'p/:postId', lazy: page(() => import('@/features/post-detail/PostDetailPage'), 'PostDetailPage') },
              {
                path: 'compose',
                handle: { chrome: false } satisfies RouteHandle,
                lazy: page(() => import('@/features/composer/load').then((m) => m.loadComposerPage()), 'ComposerPage'),
              },
              { path: 'people', lazy: page(() => import('@/features/people/PeoplePage'), 'PeoplePage') },
              { path: 'u/:handle', lazy: page(() => import('@/features/profile/ProfilePage'), 'ProfilePage') },
              { path: 'alerts', lazy: page(() => import('@/features/alerts/AlertsPage'), 'AlertsPage') },
              {
                // RC-spec §1. `messages/new` and `messages/to/:handle` rank above `messages/:conversationId`.
                path: 'messages',
                lazy: page(() => import('@/features/messages/MessagesLayout'), 'MessagesLayout'),
                children: [
                  { index: true, lazy: page(() => import('@/features/messages/MessagesPage'), 'MessagesPage') },
                  { path: 'new', lazy: page(() => import('@/features/messages/NewGroupPage'), 'NewGroupPage') },
                  { path: 'to/:handle', lazy: threadScreen },
                  {
                    // The thread stays mounted under its info screen (a dialog from 640 px); ThreadPage renders the Outlet.
                    path: ':conversationId',
                    lazy: threadScreen,
                    children: [{ path: 'info', lazy: page(() => import('@/features/messages/ConversationInfo'), 'ConversationInfo') }],
                  },
                ],
              },
              { path: 'market', lazy: page(() => import('@/features/market/load').then((m) => m.loadMarketPage()), 'MarketPage') },
              { path: 'settings', lazy: page(() => import('@/features/settings/SettingsPage'), 'SettingsPage') },
              { path: '*', lazy: page(() => import('./NotFoundPage'), 'NotFoundPage') },
            ],
          },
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
