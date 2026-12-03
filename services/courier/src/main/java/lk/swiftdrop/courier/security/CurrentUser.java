package lk.swiftdrop.courier.security;

import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import lk.swiftdrop.courier.common.UnauthorizedException;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.util.StringUtils;

/**
 * The authenticated caller. {@code fullName} is the {@code fullName} claim of the Identity access token (null when
 * the token has none); it is what a courier profile is created from on first use.
 */
public record CurrentUser(UUID userId, Set<String> roles, String fullName) {

    static final String FULL_NAME_CLAIM = "fullName";

    public CurrentUser(UUID userId, Set<String> roles) {
        this(userId, roles, null);
    }

    public static CurrentUser current() {
        return from(SecurityContextHolder.getContext().getAuthentication());
    }

    public static CurrentUser from(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            throw new UnauthorizedException("Authentication is required");
        }
        if (!StringUtils.hasText(authentication.getName())) {
            throw new UnauthorizedException("The access token has no subject");
        }

        UUID id;
        try {
            id = UUID.fromString(authentication.getName());
            if (!id.toString().equalsIgnoreCase(authentication.getName())) {
                throw new IllegalArgumentException("Subject must be a canonical UUID");
            }
        } catch (IllegalArgumentException ex) {
            throw new UnauthorizedException("The access token has an invalid subject");
        }

        Set<String> roles = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .filter(auth -> auth.startsWith("ROLE_"))
                .map(auth -> auth.substring("ROLE_".length()))
                .collect(Collectors.toUnmodifiableSet());

        return new CurrentUser(id, roles, fullName(authentication));
    }

    private static String fullName(Authentication authentication) {
        if (authentication instanceof JwtAuthenticationToken jwtAuthentication) {
            String name = jwtAuthentication.getToken().getClaimAsString(FULL_NAME_CLAIM);
            return StringUtils.hasText(name) ? name.trim() : null;
        }
        return null;
    }

    public boolean hasRole(Role role) {
        return roles.contains(role.name());
    }

    public boolean isCourier() {
        return hasRole(Role.COURIER);
    }

    public boolean isAdmin() {
        return hasRole(Role.ADMIN);
    }
}
