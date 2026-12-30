from api.mavlink.convert import ned_to_site, site_to_ned


def test_up_becomes_negative_down_and_east_north_swap():
    assert site_to_ned(east=20, north=65, up=25) == (65, 20, -25)


def test_there_and_back_changes_nothing():
    assert ned_to_site(*site_to_ned(1, 2, 3)) == (1, 2, 3)
