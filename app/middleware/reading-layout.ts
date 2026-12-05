// The public pages to read (<IcReadingPage>): the reading layout for guests, inside the dashboard when signed in.
export default defineNuxtRouteMiddleware(to => {
  if (useUserSession().loggedIn.value) to.meta.layout = 'default'
})
