export const REDIRECT_WHEN_UNAUTHORIZED_ROUTE = '/unauthorized'
export const REDIRECT_WHEN_LOGIN_FAILED_ROUTE = '/login-error'
// Início do login: grava o state do OAuth e redireciona ao Keycloak (DEV-262)
export const LOGIN_ROUTE = '/api/auth/login'
// Logout SSO por navegação de topo: Keycloak encerra a sessão e volta ao login
export const SSO_LOGOUT_ROUTE = '/api/auth/sso-logout'
// Fora do Chrome o Gov.br vai na navegação de topo, depois do Keycloak
export const SSO_LOGOUT_GOVBR_ROUTE = '/api/auth/sso-logout/govbr'
