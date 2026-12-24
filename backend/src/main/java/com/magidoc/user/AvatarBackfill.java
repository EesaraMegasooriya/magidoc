package com.magidoc.user;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/** Gives every existing user without a picture a random illustrated avatar (runs at start-up; idempotent). */
@Component
@RequiredArgsConstructor
@Slf4j
public class AvatarBackfill implements ApplicationRunner {

    private final UserRepository users;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        List<User> missing = users.findByAvatarIsNull();
        if (missing.isEmpty()) return;
        missing.forEach(u -> u.setAvatar(Avatars.random()));
        users.saveAll(missing);
        log.info("Gave {} user(s) a random profile picture", missing.size());
    }
}
