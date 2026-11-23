// The only shape in which a user is ever sent to clients.
export const publicUser = (u) => ({
  id: String(u._id),
  name: u.userName,
  email: u.email,
  roles: u.roles,
  phoneNumber: u.phoneNumber ?? null,
  isActive: u.isActive,
  authProviders: u.authProviders,
  emailVerified: u.emailVerified,
  emailNotifications: u.emailNotifications !== false,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});
